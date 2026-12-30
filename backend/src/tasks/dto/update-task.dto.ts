import {
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  IsArray,
  ArrayNotEmpty,
  ArrayUnique,
  IsUUID,
  Min,
  Max,
  MaxLength,
  ArrayMaxSize,
} from 'class-validator';

export class UpdateTaskDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  category?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10000)
  description?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(300, { each: true })
  checklistItems?: string[];

  @IsOptional()
  @IsIn(['LOW', 'MEDIUM', 'HIGH'])
  priority?: 'LOW' | 'MEDIUM' | 'HIGH';

  @IsOptional()
  @IsIn(['NONE', 'DAILY', 'WEEKLY', 'MONTHLY'])
  repetition?: 'NONE' | 'DAILY' | 'WEEKLY' | 'MONTHLY';

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  recurrenceInterval?: number;

  @IsOptional()
  @IsIn(['FIXED_SCHEDULE', 'AFTER_COMPLETION'])
  recurrenceMode?: 'FIXED_SCHEDULE' | 'AFTER_COMPLETION';

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  recurrenceWeekdays?: number[];

  @IsOptional()
  @IsIn(['THIS', 'THIS_AND_FUTURE'])
  recurrenceScope?: 'THIS' | 'THIS_AND_FUTURE';

  @IsOptional()
  @IsOptional()
  @IsDateString({ strict: true })
  dueDate?: string | null;

  @IsOptional()
  @Matches(/^(?:[01]\d|2[0-3]):[0-5]\d$/)
  dueTime?: string | null;

  @IsOptional()
  @IsUUID()
  assigneeId?: string;

  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(50)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  assigneeIds?: string[];

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2_147_483_647)
  pointsAwarded?: number;

  @IsOptional()
  @IsUUID()
  pointsAwardedTo?: string | null;
}
