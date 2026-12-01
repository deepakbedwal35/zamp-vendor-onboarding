// Standalone queue worker entrypoint (`npm run worker`): claims and runs pipeline jobs from Postgres.
import { HttpAiClient } from './clients/ai.js';
import { loadConfig, loadEnvFile } from './config/index.js';
import { openDatabase } from './db/database.js';
import { Worker } from './jobs/worker.js';

loadEnvFile();
const config = loadConfig(process.env);
const db = await openDatabase(config.databaseUrl, Math.max(2, config.worker.concurrency + 1));
const worker = new Worker({ db, ai: new HttpAiClient(config.ai), config }, config.worker);
worker.start();
console.log(`Worker ${worker.id} started: ${config.worker.concurrency} runs at a time (AI service: ${config.ai.url})`);

let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    if (stopping) return;
    stopping = true;
    console.log(`Worker ${worker.id} stopping: finishing the runs in progress…`);
    await worker.stop();
    await db.close();
    process.exit(0);
  });
}
