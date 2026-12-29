import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsOptional, IsString, IsUrl, Length, Matches, MaxLength } from 'class-validator';

export class GenerateStrategyProposalDto {
  @IsString() @Length(30, 3000) researchBrief!: string;
  @IsString() @Length(3, 20) @Matches(/^[A-Z]{2,6}\/[A-Z]{2,6}$/) symbol!: string;
  @IsString() @IsIn(['1m','5m','15m','1h','4h','1d']) timeframe!: string;
  @IsOptional() @IsArray() @ArrayMinSize(0) @ArrayMaxSize(10)
  @IsUrl({ protocols: ['https'], require_protocol: true }, { each: true })
  @MaxLength(500, { each: true }) evidenceUrls?: string[];
}
