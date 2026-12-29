import {
  ConflictException, ForbiddenException, HttpException, HttpStatus, Injectable, OnModuleInit, ServiceUnavailableException, UnauthorizedException,
} from '@nestjs/common';
import { createHash, randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { PersistenceService } from '../persistence/persistence.service';
import { PAPER_STARTING_CASH_USD } from '@vto/trading-domain';
import type { AuthenticatedUser, VtoRole } from './auth.types';

const scrypt = promisify(scryptCallback);
const SESSION_TTL_HOURS = 12;
const DEFAULT_ACCOUNT_ID = 'default-paper';

interface UserRow {
  user_id: string; account_id: string; email: string; password_hash: string; role: VtoRole; is_active: boolean;
}

@Injectable()
export class AuthService implements OnModuleInit {
  constructor(private readonly persistence: PersistenceService) {}

  async onModuleInit(): Promise<void> {
    await this.persistence.waitUntilReady?.();
    if (!this.persistence.isEnabled()) return;
    const email = process.env.VTO_BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
    const password = process.env.VTO_BOOTSTRAP_ADMIN_PASSWORD;
    if (!email && !password) return;
    if (!email || !password || password.length < 14) {
      throw new Error('Set both VTO_BOOTSTRAP_ADMIN_EMAIL and VTO_BOOTSTRAP_ADMIN_PASSWORD (minimum 14 characters).');
    }
    const hash = await this.hashPassword(password);
    await this.persistence.transaction(async client => {
      await client.query(
        `INSERT INTO vto_users(user_id, account_id, email, password_hash, role)
         VALUES($1,$2,$3,$4,'OWNER') ON CONFLICT(account_id,email) DO NOTHING`,
        [randomUUID(), DEFAULT_ACCOUNT_ID, email, hash],
      );
      await client.query(
        `INSERT INTO vto_account_memberships(account_id,user_id,role)
         SELECT account_id,user_id,role FROM vto_users WHERE account_id=$1 AND email=$2
         ON CONFLICT(account_id,user_id) DO UPDATE SET role=EXCLUDED.role`,
        [DEFAULT_ACCOUNT_ID,email],
      );
    });
  }

  private ensureDatabase(): void {
    if (!this.persistence.isEnabled()) {
      throw new ServiceUnavailableException('Authentication requires PostgreSQL. Configure DATABASE_URL; API access fails closed without persistent sessions.');
    }
  }

  private async hashPassword(password: string): Promise<string> {
    const salt = randomBytes(16);
    const derived = await scrypt(password, salt, 64) as Buffer;
    return `scrypt:${salt.toString('hex')}:${derived.toString('hex')}`;
  }

  private async verifyPassword(password: string, encoded: string): Promise<boolean> {
    const [algorithm, saltHex, hashHex] = encoded.split(':');
    if (algorithm !== 'scrypt' || !saltHex || !hashHex) return false;
    const expected = Buffer.from(hashHex, 'hex');
    const actual = await scrypt(password, Buffer.from(saltHex, 'hex'), expected.length) as Buffer;
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  }

  private async assertLoginNotLocked(identifierHash: string): Promise<void> {
    const locked = await this.persistence.transaction(async client => {
      await client.query(
        `INSERT INTO vto_auth_login_attempts(identifier_hash,failed_attempts,window_started_at)
         VALUES($1,0,NOW()) ON CONFLICT(identifier_hash) DO NOTHING`,
        [identifierHash],
      );
      const result = await client.query<{
        failed_attempts: number; window_started_at: Date | string; locked_until: Date | string | null;
      }>(
        'SELECT failed_attempts,window_started_at,locked_until FROM vto_auth_login_attempts WHERE identifier_hash=$1 FOR UPDATE',
        [identifierHash],
      );
      const state = result.rows[0];
      if (!state) return false;
      if (state.locked_until && new Date(state.locked_until).getTime() > Date.now()) return true;
      if (Date.now() - new Date(state.window_started_at).getTime() >= 15 * 60 * 1000) {
        await client.query(
          `UPDATE vto_auth_login_attempts SET failed_attempts=0,window_started_at=NOW(),
           locked_until=NULL,updated_at=NOW() WHERE identifier_hash=$1`, [identifierHash],
        );
      }
      return false;
    });
    if (locked) throw new HttpException('Too many failed login attempts. Try again in 15 minutes.', HttpStatus.TOO_MANY_REQUESTS);
  }

  private async recordFailedLogin(identifierHash: string): Promise<void> {
    await this.persistence.transaction(client => client.query(
      `UPDATE vto_auth_login_attempts SET
         failed_attempts=CASE WHEN window_started_at < NOW()-INTERVAL '15 minutes' THEN 1 ELSE failed_attempts+1 END,
         window_started_at=CASE WHEN window_started_at < NOW()-INTERVAL '15 minutes' THEN NOW() ELSE window_started_at END,
         locked_until=CASE
           WHEN (CASE WHEN window_started_at < NOW()-INTERVAL '15 minutes' THEN 1 ELSE failed_attempts+1 END) >= 10
           THEN NOW()+INTERVAL '15 minutes' ELSE NULL END,
         updated_at=NOW()
       WHERE identifier_hash=$1`, [identifierHash],
    ));
  }

  async login(emailInput: string, password: string, accountId = DEFAULT_ACCOUNT_ID): Promise<{ accessToken: string; tokenType: 'Bearer'; expiresAt: string; user: AuthenticatedUser }> {
    this.ensureDatabase();
    const email = emailInput.trim().toLowerCase();
    const identifierHash = createHash('sha256').update(email).digest('hex');
    await this.assertLoginNotLocked(identifierHash);
    const rows = await this.persistence.transaction(async client => {
      const result = await client.query<UserRow>(
        `SELECT u.user_id,m.account_id,u.email,u.password_hash,m.role,u.is_active
         FROM vto_users u
         JOIN vto_account_memberships m ON m.user_id=u.user_id
         WHERE m.account_id=$1 AND u.email=$2`,
        [accountId, email],
      );
      return result.rows;
    });
    const user = rows[0];
    const passwordValid = await this.verifyPassword(
      password, user?.password_hash ?? `scrypt:${'00'.repeat(16)}:${'00'.repeat(64)}`,
    );
    if (!user || !user.is_active || !passwordValid) {
      await this.recordFailedLogin(identifierHash);
      throw new UnauthorizedException('Invalid email or password.');
    }
    const accessToken = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + SESSION_TTL_HOURS * 60 * 60 * 1000);
    const tokenHash = createHash('sha256').update(accessToken).digest('hex');
    await this.persistence.transaction(async client => {
      await client.query(
        'INSERT INTO vto_sessions(session_id,user_id,active_account_id,token_hash,expires_at) VALUES($1,$2,$3,$4,$5)',
        [randomUUID(), user.user_id, user.account_id, tokenHash, expiresAt],
      );
      await client.query('UPDATE vto_users SET last_login_at=NOW(),updated_at=NOW() WHERE user_id=$1',[user.user_id]);
      await client.query('DELETE FROM vto_sessions WHERE expires_at < NOW() OR revoked_at < NOW() - INTERVAL \'30 days\'');
      await client.query(
        `UPDATE vto_auth_login_attempts SET failed_attempts=0,window_started_at=NOW(),
         locked_until=NULL,updated_at=NOW() WHERE identifier_hash=$1`, [identifierHash],
      );
      await client.query(
        `INSERT INTO vto_audit_logs(audit_id,account_id,actor_user_id,action,resource_type,resource_id,details)
         VALUES($1,$2,$3,'AUTH_LOGIN','SESSION',$4,'{}'::jsonb)`,
        [randomUUID(), user.account_id, user.user_id, tokenHash.slice(0, 12)],
      );
    });
    return {
      accessToken, tokenType: 'Bearer', expiresAt: expiresAt.toISOString(),
      user: { userId: user.user_id, accountId: user.account_id, email: user.email, role: user.role },
    };
  }


  async createAccount(actor: AuthenticatedUser): Promise<{ accountId: string; mode: 'PAPER'; currency: 'USD'; startingCash: number }> {
    this.ensureDatabase();
    if (actor.role !== 'OWNER') throw new ForbiddenException('Only an owner can provision another paper account.');
    const accountId = `paper-${randomUUID()}`;
    await this.persistence.transaction(async client => {
      await client.query(`INSERT INTO vto_accounts(account_id,mode,currency) VALUES($1,'PAPER','USD')`, [accountId]);
      await client.query(
        `INSERT INTO vto_account_balances(account_id,starting_cash_usd,cash_usd,kill_switch_active)
         VALUES($1,$2,$2,FALSE)`, [accountId,PAPER_STARTING_CASH_USD],
      );
      await client.query(
        `INSERT INTO vto_account_memberships(account_id,user_id,role) VALUES($1,$2,'OWNER')`,
        [accountId,actor.userId],
      );
      await client.query(
        `INSERT INTO vto_audit_logs(audit_id,account_id,actor_user_id,action,resource_type,resource_id,details)
         VALUES($1,$2,$3,'PAPER_ACCOUNT_CREATED','ACCOUNT',$2,$4::jsonb)`,
        [randomUUID(),accountId,actor.userId,JSON.stringify({mode:'PAPER',startingCash:PAPER_STARTING_CASH_USD})],
      );
    });
    return { accountId, mode: 'PAPER', currency: 'USD', startingCash: PAPER_STARTING_CASH_USD };
  }

  async listAccountMembers(actor: AuthenticatedUser): Promise<Array<{userId:string;email:string;role:VtoRole;isActive:boolean}>> {
    this.ensureDatabase();
    if(actor.role!=='OWNER'&&actor.role!=='ADMIN')throw new ForbiddenException('Only an owner or administrator can view account membership.');
    const result=await this.persistence.transaction(client=>client.query<{
      user_id:string;email:string;role:VtoRole;is_active:boolean;
    }>(
      `SELECT m.user_id,u.email,m.role,u.is_active
       FROM vto_account_memberships m JOIN vto_users u ON u.user_id=m.user_id
       WHERE m.account_id=$1 ORDER BY CASE m.role WHEN 'OWNER' THEN 0 WHEN 'ADMIN' THEN 1 ELSE 2 END,u.email`,
      [actor.accountId],
    ));
    return result.rows.map(row=>({userId:row.user_id,email:row.email,role:row.role,isActive:row.is_active}));
  }

  async addAccountMember(
    actor: AuthenticatedUser, emailInput: string, role: VtoRole,
  ): Promise<{ userId: string; accountId: string; email: string; role: VtoRole }> {
    this.ensureDatabase();
    if (actor.role !== 'OWNER' && actor.role !== 'ADMIN') throw new ForbiddenException('Only an owner or administrator can manage account membership.');
    if (role === 'OWNER') throw new ForbiddenException('Owner membership cannot be delegated.');
    if (actor.role === 'ADMIN' && role === 'ADMIN') throw new ForbiddenException('Only an owner can add another administrator.');
    const email = emailInput.trim().toLowerCase();
    return this.persistence.transaction(async client => {
      const selected = await client.query<{ user_id: string; email: string; is_active: boolean }>(
        'SELECT user_id,email,is_active FROM vto_users WHERE LOWER(email)=LOWER($1) FOR UPDATE',
        [email],
      );
      const member = selected.rows[0];
      if (!member || !member.is_active) throw new ConflictException('An active user with this email must already exist in another paper account.');
      const existingMembership = await client.query<{ role: VtoRole }>(
        'SELECT role FROM vto_account_memberships WHERE account_id=$1 AND user_id=$2 FOR UPDATE',
        [actor.accountId,member.user_id],
      );
      if (existingMembership.rows[0]?.role === 'OWNER') {
        throw new ForbiddenException('The account owner membership cannot be changed.');
      }
      if (actor.role === 'ADMIN' && existingMembership.rows[0]?.role === 'ADMIN') {
        throw new ForbiddenException('Only an owner can change an administrator membership.');
      }
      await client.query(
        `INSERT INTO vto_account_memberships(account_id,user_id,role)
         VALUES($1,$2,$3)
         ON CONFLICT(account_id,user_id) DO UPDATE SET role=EXCLUDED.role`,
        [actor.accountId,member.user_id,role],
      );
      await client.query(
        `INSERT INTO vto_audit_logs(audit_id,account_id,actor_user_id,action,resource_type,resource_id,details)
         VALUES($1,$2,$3,'AUTH_ACCOUNT_MEMBER_ADDED','USER',$4,$5::jsonb)`,
        [randomUUID(),actor.accountId,actor.userId,member.user_id,JSON.stringify({email,role})],
      );
      return { userId: member.user_id, accountId: actor.accountId, email: member.email, role };
    });
  }

  async removeAccountMember(actor: AuthenticatedUser, userId: string): Promise<{ removed: true; userId: string; accountId: string }> {
    this.ensureDatabase();
    if (actor.role !== 'OWNER' && actor.role !== 'ADMIN') throw new ForbiddenException('Only an owner or administrator can manage account membership.');
    return this.persistence.transaction(async client => {
      const selected = await client.query<{ role: VtoRole }>(
        'SELECT role FROM vto_account_memberships WHERE account_id=$1 AND user_id=$2 FOR UPDATE',
        [actor.accountId,userId],
      );
      const membership = selected.rows[0];
      if (!membership) throw new ConflictException('Account membership was not found.');
      if (membership.role === 'OWNER') throw new ForbiddenException('The account owner membership cannot be removed.');
      if (actor.role === 'ADMIN' && membership.role === 'ADMIN') {
        throw new ForbiddenException('Only an owner can remove an administrator.');
      }
      await client.query(
        'DELETE FROM vto_account_memberships WHERE account_id=$1 AND user_id=$2',
        [actor.accountId,userId],
      );
      await client.query(
        `INSERT INTO vto_audit_logs(audit_id,account_id,actor_user_id,action,resource_type,resource_id,details)
         VALUES($1,$2,$3,'AUTH_ACCOUNT_MEMBER_REMOVED','USER',$4,'{}'::jsonb)`,
        [randomUUID(),actor.accountId,actor.userId,userId],
      );
      return { removed: true, userId, accountId: actor.accountId };
    });
  }

  async createUser(actor: AuthenticatedUser, emailInput: string, password: string, role: VtoRole): Promise<{userId:string;email:string;role:VtoRole;accountId:string}> {
    this.ensureDatabase();
    if (actor.role !== 'OWNER' && actor.role !== 'ADMIN') throw new ForbiddenException('Only an owner or administrator can provision users.');
    if (role === 'OWNER') throw new ForbiddenException('Owner role cannot be delegated through user provisioning.');
    if (actor.role === 'ADMIN' && role === 'ADMIN') throw new ForbiddenException('Only an owner can provision another administrator.');
    const email=emailInput.trim().toLowerCase();
    const hash=await this.hashPassword(password);
    const userId=randomUUID();
    try {
      return await this.persistence.transaction(async client=>{
        const result=await client.query<{user_id:string;email:string;role:VtoRole;account_id:string}>(
          `INSERT INTO vto_users(user_id,account_id,email,password_hash,role)
           VALUES($1,$2,$3,$4,$5) RETURNING user_id,email,role,account_id`,
          [userId,actor.accountId,email,hash,role]);
        await client.query(
          `INSERT INTO vto_account_memberships(account_id,user_id,role)
           VALUES($1,$2,$3)`,
          [actor.accountId,userId,role]);
        await client.query(
          `INSERT INTO vto_audit_logs(audit_id,account_id,actor_user_id,action,resource_type,resource_id,details)
           VALUES($1,$2,$3,'AUTH_USER_CREATED','USER',$4,$5::jsonb)`,
          [randomUUID(),actor.accountId,actor.userId,userId,JSON.stringify({email,role})]);
        const row=result.rows[0];
        return { userId: row.user_id, accountId: row.account_id, email: row.email, role: row.role };
      });
    } catch(error) {
      if ((error as {code?:string})?.code==='23505') throw new ConflictException('A login identity with this email already exists. Add that existing user to the account instead.');
      throw error;
    }
  }

  async authenticate(token: string): Promise<AuthenticatedUser> {
    this.ensureDatabase();
    if (!token || token.length > 512) throw new UnauthorizedException('Invalid session token.');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const result = await this.persistence.transaction(async client => client.query<UserRow & { expires_at: Date | string }>(
      `SELECT u.user_id,s.active_account_id AS account_id,u.email,m.role,u.is_active,s.expires_at
       FROM vto_sessions s
       JOIN vto_users u ON u.user_id=s.user_id
       JOIN vto_account_memberships m
         ON m.user_id=u.user_id AND m.account_id=s.active_account_id
       WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>NOW()
         AND u.is_active=TRUE`,
      [tokenHash],
    ));
    const user = result.rows[0];
    if (!user) throw new UnauthorizedException('Session is invalid or expired.');
    return { userId: user.user_id, accountId: user.account_id, email: user.email, role: user.role };
  }

  async logout(token: string): Promise<void> {
    this.ensureDatabase();
    const tokenHash = createHash('sha256').update(token).digest('hex');
    await this.persistence.transaction(async client => {
      await client.query('UPDATE vto_sessions SET revoked_at=NOW() WHERE token_hash=$1 AND revoked_at IS NULL', [tokenHash]);
    });
  }
}
