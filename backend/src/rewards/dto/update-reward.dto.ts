import { IsInt, IsOptional, IsString, Min } from 'class-validator';

export class UpdateRewardDto {
  @IsOptional()
  @IsString()
  title?: string;

  @IsOptional()
  @IsString()
  description?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  cost?: number;
}
