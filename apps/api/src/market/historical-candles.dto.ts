import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsISO8601, IsNumber, IsOptional, IsString, MaxLength, Min, ValidateNested } from 'class-validator';
import { PAPER_SYMBOL_ALLOWLIST } from '@vto/trading-domain';

export class HistoricalCandleDto {
  @IsISO8601() timestamp!: string;
  @Type(() => Number) @IsNumber({ allowNaN: false, allowInfinity: false }) @Min(0.00000001) open!: number;
  @Type(() => Number) @IsNumber({ allowNaN: false, allowInfinity: false }) @Min(0.00000001) high!: number;
  @Type(() => Number) @IsNumber({ allowNaN: false, allowInfinity: false }) @Min(0.00000001) low!: number;
  @Type(() => Number) @IsNumber({ allowNaN: false, allowInfinity: false }) @Min(0.00000001) close!: number;
  @IsOptional() @Type(() => Number) @IsNumber({ allowNaN: false, allowInfinity: false }) @Min(0) volume?: number;
}

export class ImportCandlesDto {
  @IsString() @IsIn([...PAPER_SYMBOL_ALLOWLIST]) symbol!: string;
  @IsString() @IsIn(['1m','5m','15m','1h','4h','1d']) timeframe!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(20000)
  @ValidateNested({ each: true }) @Type(() => HistoricalCandleDto)
  candles!: HistoricalCandleDto[];
}
