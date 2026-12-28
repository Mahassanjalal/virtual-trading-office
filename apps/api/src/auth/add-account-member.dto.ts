import { IsEmail, IsIn, IsString, MaxLength } from 'class-validator';
import type { VtoRole } from './auth.types';

export class AddAccountMemberDto {
  @IsEmail() @MaxLength(254) email!: string;
  @IsString() @IsIn(['ADMIN','OPERATOR','RESEARCHER','VIEWER'])
  role!: Exclude<VtoRole,'OWNER'>;
}
