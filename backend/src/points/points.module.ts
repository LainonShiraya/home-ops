import { Global, Module } from '@nestjs/common';
import { PointsLedgerService } from './points-ledger.service.js';

@Global()
@Module({
  providers: [PointsLedgerService],
  exports: [PointsLedgerService],
})
export class PointsModule {}
