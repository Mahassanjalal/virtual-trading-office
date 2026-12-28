import { IsIn, IsNumber, IsOptional, IsString, IsUUID, MaxLength, Min } from 'class-validator';
export class PaperFillDto {
  @IsNumber() @Min(0.000001) quantity!: number;
  @IsNumber() @Min(0.01) referencePrice!: number;
}
export class CancelPaperOrderDto {
  @IsOptional() @IsString() @MaxLength(250) reason?: string;
}
