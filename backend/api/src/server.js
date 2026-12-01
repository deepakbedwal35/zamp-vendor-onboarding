// API server entrypoint: loads config, opens Postgres, seeds staff, and starts Express + optional worker.
import { HttpAiClient } from './clients/ai.js';
import { loadConfig, loadEnvFile } from './config/index.js';
import { openDatabase } from './db/database.js';
import { createApp } from './http/app.js';
import { Worker } from './jobs/worker.js';
import { seedStaffAccounts } from './services/auth.js';

loadEnvFile();
const config = loadConfig(process.env);
const db = await openDatabase(config.databaseUrl, config.dbPoolMax);
await seedStaffAccounts(db, config);
const ai = new HttpAiClient(config.ai);

// Simplest setup: this process also runs a queue worker. To scale, set RUN_WORKER=false on the API
// and start as many `npm run worker` processes as the queue needs (they all share the Postgres queue).
const worker = config.worker.embedded ? new Worker({ db, ai, config }, config.worker) : null;
worker?.start();

const app = createApp({ config, db, ai, onQueued: () => worker?.kick() });
const server = app.listen(config.port, () => {
  console.log(`API listening on http://localhost:${config.port} (AI service: ${config.ai.url}; worker: ${worker ? `in this process, ${config.worker.concurrency} at a time` : 'separate'})`);
});

// Graceful shutdown: stop taking requests and jobs, let running jobs finish, then close the database pool.
let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    if (stopping) return;
    stopping = true;
    server.close();
    await worker?.stop();
    await db.close();
    process.exit(0);
  });
}
