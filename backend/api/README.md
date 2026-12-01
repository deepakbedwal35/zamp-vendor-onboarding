# backend/api

Express HTTP API and background queue worker (`@onboard/api`).
Key files: `src/server.js`, `src/worker.js`, and `package.json`.
Pure business rules (`backend/rules/`) and Python AI logic (`backend/ai-service/`) do NOT belong here.
Connects to PostgreSQL, `@onboard/rules`, and `backend/ai-service` over HTTP.
