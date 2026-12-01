# backend/api/src

Source root for the API server and queue worker.
Key files: `server.js` (API entrypoint), `worker.js` (worker entrypoint), and `types.js`.
SQL queries outside `repositories/` and pure rules (`backend/rules/`) do NOT belong here.
Wires `config/`, `db/`, `clients/`, `http/`, `jobs/`, and `pipeline/`.
