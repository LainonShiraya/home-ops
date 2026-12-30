#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/4f067e6ad0fa9a6abeb53ac7b44e82c7c57465a4e750ecdf27d45de70a356414/contract';
import startContract from '../../snapshots/4f067e6ad0fa9a6abeb53ac7b44e82c7c57465a4e750ecdf27d45de70a356414/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/80e5050ca10f67c4c4804fa78071106d86f8111812ed7725caede5223ca531ff/contract';
import endContract from '../../snapshots/80e5050ca10f67c4c4804fa78071106d86f8111812ed7725caede5223ca531ff/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, lit, placeholder, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addColumn({
        schema: 'public',
        table: 'Household',
        column: col('timeZone', 'text', {
          notNull: true,
          default: lit('Europe/Warsaw'),
          codecRef: { codecId: 'pg/text@1' },
        }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Task',
        column: col('dueTime', 'time', { codecRef: { codecId: 'pg/time-string@1' } }),
      }),
      this.alterColumnType({
        schema: 'public',
        table: 'Task',
        column: 'dueDate',
        type: 'date',
        using: sql`("dueDate" AT TIME ZONE 'Europe/Warsaw')::date`,
      }),
      this.dropNotNull({ schema: 'public', table: 'Task', column: 'dueDate' }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
