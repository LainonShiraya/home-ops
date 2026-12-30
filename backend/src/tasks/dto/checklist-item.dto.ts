import { IsBoolean, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class CreateChecklistItemDto {
  @IsString()
  @MaxLength(300)
  content!: string;
}

export class UpdateChecklistItemDto {
  @IsOptional()
  @IsString()
  @MaxLength(300)
  content?: string;

  @IsOptional()
  @IsBoolean()
  completed?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(49)
  position?: number;
}
