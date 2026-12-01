# backend/api/scripts

Operational CLI scripts for testing a running stack (`smoke.js`, `burst.js`, `client.js`).
Key files: `smoke.js` (end-to-end scenarios) and `burst.js` (concurrent load test).
Unit/Vitest tests and production server code do NOT belong here.
Connects to the running API over HTTP (and Postgres for `burst.js` worker stats).
