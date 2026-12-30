#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/80e5050ca10f67c4c4804fa78071106d86f8111812ed7725caede5223ca531ff/contract';
import startContract from '../../snapshots/80e5050ca10f67c4c4804fa78071106d86f8111812ed7725caede5223ca531ff/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/8ffdbc4e732970ca0948dd368bda5a0df281661e1e78f005fd406f749292568b/contract';
import endContract from '../../snapshots/8ffdbc4e732970ca0948dd368bda5a0df281661e1e78f005fd406f749292568b/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'Task',
        column: col('createdAt', 'timestamptz', {
          codecRef: { codecId: 'pg/timestamptz-string@1' },
        }),
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
