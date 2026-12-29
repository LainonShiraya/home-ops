import { Body, Controller, Get, Patch } from '@nestjs/common';
import { IsBoolean } from 'class-validator';
import { CurrentActor, CurrentClerkUser } from './current-actor.decorator.js';
import { UserIdentityService } from './user-identity.service.js';

class UpdateUserSettingsDto {
  @IsBoolean()
  notificationsMuted!: boolean;
}

@Controller('auth')
export class AuthController {
  constructor(private readonly identities: UserIdentityService) {}

  @Get('me')
  async me(@CurrentActor() userId: string, @CurrentClerkUser() clerkId: string) {
    const [user, settings] = await Promise.all([
      this.identities.syncFromClerk(clerkId),
      this.identities.getSettings(userId),
    ]);
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      username: user.username,
      settings,
    };
  }

  @Patch('settings')
  updateSettings(
    @CurrentActor() userId: string,
    @Body() dto: UpdateUserSettingsDto,
  ) {
    return this.identities.setNotificationsMuted(userId, dto.notificationsMuted);
  }
}
