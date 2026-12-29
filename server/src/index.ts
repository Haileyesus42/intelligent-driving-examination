import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { openDb } from './db.js';
import { isSeeded, seedDatabase } from './seed/run.js';

const cfg = loadConfig();
const db = openDb(cfg.DATABASE_PATH);

if (cfg.SEED_ON_START && !isSeeded(db)) {
  seedDatabase(db, { history: cfg.DEMO_HISTORY });
  console.log('Empty database: loaded mock data.');
}

const app = await buildApp(cfg, db);

const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'shutting down');
  await app.close();
  db.close();
  process.exit(0);
};
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

try {
  await app.listen({ host: cfg.HOST, port: cfg.PORT });
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
