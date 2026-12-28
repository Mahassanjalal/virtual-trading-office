import { ArrayMaxSize, ArrayMinSize, IsArray, IsObject, IsOptional, IsString, IsIn, Length, Matches, MaxLength } from 'class-validator';
export class CreateStrategyProposalDto {
  @IsString() @Length(2, 80) @Matches(/^[a-zA-Z0-9 _.-]+$/) strategyName!: string;
  @IsString() @Length(3, 20) @Matches(/^[A-Z]{2,6}\/[A-Z]{2,6}$/) symbol!: string;
  @IsString() @IsIn(['1m','5m','15m','1h','4h','1d']) timeframe!: string;
  @IsObject() parameters!: Record<string, number | string | boolean>;
  @IsString() @Length(30, 5000) thesis!: string;
  @IsOptional() @IsArray() @ArrayMaxSize(20) @ArrayMinSize(0)
  @IsString({ each: true }) @MaxLength(500, { each: true }) evidence?: string[];
  @IsOptional() @IsObject() riskAssessment?: Record<string, number | string | boolean>;
}

export class ReviewStrategyProposalDto {
  @IsOptional() @IsString() @MaxLength(1000) comment?: string;
}
