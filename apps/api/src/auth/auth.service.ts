import {
  ConflictException, ForbiddenException, Injectable, OnModuleInit, ServiceUnavailableException, UnauthorizedException,
} from '@nestjs/common';
import { createHash, randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { PersistenceService } from '../persistence/persistence.service';
import type { AuthenticatedUser, VtoRole } from './auth.types';

const scrypt = promisify(scryptCallback);
const SESSION_TTL_HOURS = 12;
const ACCOUNT_ID = 'default-paper';

interface UserRow {
  user_id: string; account_id: string; email: string; password_hash: string; role: VtoRole; is_active: boolean;
}

@Injectable()
export class AuthService implements OnModuleInit {
  constructor(private readonly persistence: PersistenceService) {}

  async onModuleInit(): Promise<void> {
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
        [randomUUID(), ACCOUNT_ID, email, hash],
      );
      await client.query(
        `INSERT INTO vto_account_memberships(account_id,user_id,role)
         SELECT account_id,user_id,role FROM vto_users WHERE account_id=$1 AND email=$2
         ON CONFLICT(account_id,user_id) DO UPDATE SET role=EXCLUDED.role`,
        [ACCOUNT_ID,email],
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

  async login(emailInput: string, password: string): Promise<{ accessToken: string; tokenType: 'Bearer'; expiresAt: string; user: AuthenticatedUser }> {
    this.ensureDatabase();
    const email = emailInput.trim().toLowerCase();
    const rows = await this.persistence.transaction(async client => {
      const result = await client.query<UserRow>(
        `SELECT u.user_id,u.account_id,u.email,u.password_hash,m.role,u.is_active
         FROM vto_users u
         JOIN vto_account_memberships m ON m.user_id=u.user_id AND m.account_id=u.account_id
         WHERE u.account_id=$1 AND u.email=$2`,
        [ACCOUNT_ID, email],
      );
      return result.rows;
    });
    const user = rows[0];
    if (!user || !user.is_active || !(await this.verifyPassword(password, user.password_hash))) {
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


  async createUser(actor: AuthenticatedUser, emailInput: string, password: string, role: VtoRole): Promise<{userId:string;email:string;role:VtoRole;accountId:string}> {
    this.ensureDatabase();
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
      if ((error as {code?:string})?.code==='23505') throw new ConflictException('A user with this email already exists in this paper account.');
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
