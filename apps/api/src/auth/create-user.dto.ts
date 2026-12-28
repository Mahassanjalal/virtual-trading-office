import { IsEmail, IsIn, IsString, MaxLength, MinLength } from 'class-validator';
import type { VtoRole } from './auth.types';
export class CreateUserDto {
  @IsEmail() @MaxLength(254) email!: string;
  @IsString() @MinLength(14) @MaxLength(256) password!: string;
  @IsIn(['ADMIN','OPERATOR','RESEARCHER','VIEWER']) role!: Exclude<VtoRole,'OWNER'>;
}
