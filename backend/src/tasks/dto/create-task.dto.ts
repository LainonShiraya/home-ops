import {
  IsDateString,
  IsIn,
  IsNotEmpty,
  IsString,
  IsUUID,
} from "class-validator";

export class CreateTaskDto {
  @IsString()
  @IsNotEmpty()
  householdId: string;

  @IsString()
  @IsNotEmpty()
  title: string;

  @IsString()
  @IsNotEmpty()
  category: string;

  @IsIn(["LOW", "MEDIUM", "HIGH"])
  priority: "LOW" | "MEDIUM" | "HIGH";

  @IsIn(["NONE", "DAILY", "WEEKLY", "MONTHLY"])
  repetition: "NONE" | "DAILY" | "WEEKLY" | "MONTHLY";

  @IsDateString()
  dueDate: string;

  @IsUUID()
  assigneeId: string;

  @IsUUID()
  createdBy: string;
}