# backend/api/src/config

Environment variable loading and Zod-validated configuration.
Key file: `index.js` (`loadConfig`, `loadEnvFile`).
Secrets, database connections, and route logic do NOT belong here.
Consumed by `server.js`, `worker.js`, and `test/harness.js`.
