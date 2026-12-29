import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { TasksModule } from './tasks/tasks.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { PointsModule } from './points/points.module.js';
import { RewardsModule } from './rewards/rewards.module.js';
import { AuthModule } from './auth/auth.module.js';
import { HouseholdsModule } from './households/households.module.js';
@Module({
  imports: [AuthModule, HouseholdsModule, TasksModule, RewardsModule, PrismaModule, PointsModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
