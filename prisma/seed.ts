import 'dotenv/config';

import { PrismaClient } from '@prisma/client';

import { runSeedCommand } from './seed-runner';

runSeedCommand(process.env, () => new PrismaClient(), {
  log: (message) => console.log(message),
  error: (message, cause) => {
    if (cause === undefined) {
      console.error(message);
    } else {
      console.error(message, cause);
    }
  },
})
  .then((exitCode) => {
    process.exitCode = exitCode;
  })
  .catch((error: unknown) => {
    console.error('seeding failed', error);
    process.exitCode = 1;
  });
