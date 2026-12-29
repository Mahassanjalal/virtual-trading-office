import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsISO8601, IsNumber, IsOptional, IsString, IsObject, Max, MaxLength, Min, ValidateNested } from 'class-validator';

export class BacktestCandleDto {
  @IsISO8601()
  timestamp!: string;

  @Type(() => Number) @IsNumber({ allowNaN: false, allowInfinity: false }) @Min(0.00000001)
  open!: number;

  @Type(() => Number) @IsNumber({ allowNaN: false, allowInfinity: false }) @Min(0.00000001)
  high!: number;

  @Type(() => Number) @IsNumber({ allowNaN: false, allowInfinity: false }) @Min(0.00000001)
  low!: number;

  @Type(() => Number) @IsNumber({ allowNaN: false, allowInfinity: false }) @Min(0.00000001)
  close!: number;

  @IsOptional() @Type(() => Number) @IsNumber({ allowNaN: false, allowInfinity: false }) @Min(0)
  volume?: number;
}

export class BacktestOptionsDto {
  @IsOptional() @Type(() => Number) @IsNumber() @Min(1) @Max(100000000)
  startingCashUsd?: number;

  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) @Max(0.05)
  feeRate?: number;

  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) @Max(500)
  slippageBps?: number;

  @IsOptional() @Type(() => Number) @IsNumber() @Min(0.01) @Max(1)
  positionFraction?: number;

  @IsOptional() @Type(() => Number) @IsNumber() @Min(21) @Max(20000)
  warmupCandles?: number;

  @IsOptional() @IsObject()
  strategyParameters?: Record<string,number>;
}

export class RunBacktestDto {
  @IsString() @MaxLength(80)
  strategy!: string;

  @IsArray() @ArrayMinSize(30) @ArrayMaxSize(20000)
  @ValidateNested({ each: true }) @Type(() => BacktestCandleDto)
  candles!: BacktestCandleDto[];

  @IsOptional() @ValidateNested() @Type(() => BacktestOptionsDto)
  options?: BacktestOptionsDto;
}


export class WalkForwardOptionsDto extends BacktestOptionsDto {
  @IsOptional() @Type(() => Number) @IsNumber() @Min(30) @Max(5000)
  trainingCandles?: number;

  @IsOptional() @Type(() => Number) @IsNumber() @Min(10) @Max(2000)
  testingCandles?: number;

  @IsOptional() @Type(() => Number) @IsNumber() @Min(1) @Max(2000)
  stepCandles?: number;
}

export class RunWalkForwardDto {
  @IsString() @MaxLength(80)
  strategy!: string;

  @IsArray() @ArrayMinSize(61) @ArrayMaxSize(20000)
  @ValidateNested({ each: true }) @Type(() => BacktestCandleDto)
  candles!: BacktestCandleDto[];

  @IsOptional() @ValidateNested() @Type(() => WalkForwardOptionsDto)
  options?: WalkForwardOptionsDto;
}
