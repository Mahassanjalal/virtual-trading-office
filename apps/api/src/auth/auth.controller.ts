import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Req, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import { AuthService } from './auth.service';
import { Public } from './public.decorator';
import { Roles } from './roles.decorator';
import { CreateUserDto } from './create-user.dto';
import type { AuthenticatedUser } from './auth.types';
import { LoginDto } from './auth.dto';
import { AddAccountMemberDto } from './add-account-member.dto';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('login')
  login(@Body() body: LoginDto) { return this.auth.login(body.email, body.password, body.accountId); }

  @Roles('OWNER')
  @Post('accounts')
  createAccount(@Req() request: Request) {
    const user=(request as Request & {user:AuthenticatedUser}).user;
    return this.auth.createAccount(user);
  }

  @Roles('OWNER','ADMIN')
  @Get('members') listMembers(@Req() request: Request) {
    const user=(request as Request & {user:AuthenticatedUser}).user;
    return this.auth.listAccountMembers(user);
  }

  @Roles('OWNER','ADMIN')
  @Post('members')
  addAccountMember(@Req() request: Request, @Body() body: AddAccountMemberDto) {
    const user=(request as Request & {user:AuthenticatedUser}).user;
    return this.auth.addAccountMember(user,body.email,body.role);
  }

  @Roles('OWNER','ADMIN')
  @Delete('members/:userId')
  removeAccountMember(@Req() request: Request, @Param('userId', new ParseUUIDPipe()) userId: string) {
    const user=(request as Request & {user:AuthenticatedUser}).user;
    return this.auth.removeAccountMember(user,userId);
  }

  @Roles('OWNER','ADMIN')
  @Post('users')
  createUser(@Req() request: Request,@Body() body: CreateUserDto) {
    const user=(request as Request & {user:AuthenticatedUser}).user;
    return this.auth.createUser(user,body.email,body.password,body.role);
  }

  @Post('logout')
  async logout(@Req() request: Request) {
    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw new UnauthorizedException('A bearer access token is required.');
    await this.auth.logout(header.slice(7).trim());
    return { success: true };
  }
}
