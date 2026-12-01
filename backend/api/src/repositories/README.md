# backend/api/src/repositories

All domain SQL queries live here; nothing outside this folder touches tables directly.
Key files: `runs.js`, `merchants.js`, `documents.js`, `messages.js`, `jobs.js`, `users.js`, `settings.js`, `audit.js`, `files.js`.
HTTP logic, business rules, and AI calls do NOT belong here.
Used by `services/`, `pipeline/`, `jobs/queue.js`, `storage/`, and `views/` via `db/database.js`.
