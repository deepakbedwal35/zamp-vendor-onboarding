# backend/api/src/db/migrations

Plain SQL schema migrations applied in filename order at startup.
Key files: `001_initial.sql`, `002_job_queue.sql`.
Application code, seed passwords, and ad-hoc queries do NOT belong here.
Executed by `db/database.js` (`migrate()`).
