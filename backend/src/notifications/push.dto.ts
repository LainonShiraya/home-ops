import { IsBoolean, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class PushSubscriptionDto {
  @IsString()
  @MaxLength(2048)
  endpoint!: string;

  @IsString()
  @MinLength(32)
  @MaxLength(256)
  p256dh!: string;

  @IsString()
  @MinLength(16)
  @MaxLength(128)
  auth!: string;
}

export class PushEndpointDto {
  @IsString()
  @MaxLength(2048)
  endpoint!: string;
}

export class PushPreferencesDto {
  @IsOptional()
  @IsBoolean() enabled?: boolean;
  @IsOptional()
  @IsBoolean() taskAssigned?: boolean;
  @IsOptional()
  @IsBoolean() taskCompleted?: boolean;
  @IsOptional()
  @IsBoolean() rewardRedeemed?: boolean;
  @IsOptional()
  @IsBoolean() rewardApproved?: boolean;
  @IsOptional()
  @IsBoolean() rewardRejected?: boolean;
}
