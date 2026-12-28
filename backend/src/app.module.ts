import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { TasksModule } from './tasks/tasks.module.js';
import { PrismaService } from './prisma/prisma.service.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { PointsModule } from './points/points.module.js';
@Module({
  imports: [TasksModule, PrismaModule, PointsModule],
  controllers: [AppController],
  providers: [AppService, PrismaService],
})
export class AppModule {}
