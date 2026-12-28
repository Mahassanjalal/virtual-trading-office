import { IsEmail, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
export class LoginDto {
  @IsEmail() @MaxLength(254) email!: string;
  @IsString() @MinLength(1) @MaxLength(256) password!: string;
  @IsOptional() @IsString() @MaxLength(80) @Matches(/^(default-paper|paper-[0-9a-f-]{36})$/i)
  accountId?: string;
}