#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/229dacd6ebacfc7e2fe69856f9935fa43753278047ce51858a6c32124b62ca5e/contract';
import startContract from '../../snapshots/229dacd6ebacfc7e2fe69856f9935fa43753278047ce51858a6c32124b62ca5e/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/c389e6008430feb4aea75d7f6fc921dc9afc6fc3529d1751a88dcc75f5c60740/contract';
import endContract from '../../snapshots/c389e6008430feb4aea75d7f6fc921dc9afc6fc3529d1751a88dcc75f5c60740/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addCheckConstraint({
        schema: 'public',
        table: 'HouseholdPoints',
        constraint: 'HouseholdPoints_points_nonnegative_2f2703ae',
        expression: sql`"points" >= 0`,
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
