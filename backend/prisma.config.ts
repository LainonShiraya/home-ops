import 'dotenv/config';
import { definePrismaConfig } from 'prisma/config';
import { defineConfig as ormConfig } from '@prisma/orm-postgres/config';

export default definePrismaConfig({
  orm: ormConfig({
    contract: "./src/prisma/contract.prisma",
    migrations: {
      dir: "./migrations-v8",
    },
    db: {
      connection: process.env['DATABASE_URL']!,
    },
  }),
});
