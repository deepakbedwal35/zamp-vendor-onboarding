# backend/api/src/http/controllers

Request parsing, Zod validation, and HTTP response formatting.
Key files: `auth.js`, `applications.js`, `review.js`, `admin.js`, `samples.js`.
SQL queries and multi-step business logic do NOT belong here.
Called by `http/routes/`; delegates to `services/`.
