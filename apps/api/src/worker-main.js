// A standalone queue worker: `npm run worker`. Run as many copies as the queue needs, on any machine
// that can reach Postgres and the AI service. They coordinate only through the jobs table (SKIP LOCKED).
import { HttpAiClient } from './ai/client.js';
import { loadConfig, loadEnvFile } from './config.js';
import { openDatabase } from './db/database.js';
import { Worker } from './worker.js';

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
