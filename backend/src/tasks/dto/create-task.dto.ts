import {
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Min,
} from 'class-validator';

export class CreateTaskDto {
  @IsString()
  @IsNotEmpty()
  householdId!: string;

  @IsString()
  @IsNotEmpty()
  title!: string;

  @IsString()
  @IsNotEmpty()
  category!: string;

  @IsIn(['LOW', 'MEDIUM', 'HIGH'])
  priority!: 'LOW' | 'MEDIUM' | 'HIGH';

  @IsIn(['NONE', 'DAILY', 'WEEKLY', 'MONTHLY'])
  repetition!: 'NONE' | 'DAILY' | 'WEEKLY' | 'MONTHLY';

  @IsDateString()
  dueDate!: string;

  @IsUUID()
  assigneeId!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  pointsAwarded?: number;

  @IsOptional()
  @IsUUID()
  pointsAwardedTo?: string | null;
}
