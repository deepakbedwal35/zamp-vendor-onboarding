# backend/api/src/db

PostgreSQL connection pool, transaction wrapper, and migration runner.
Key files: `database.js` (`openDatabase`, `makeDb`, `migrate`) and `migrations/`.
Domain-specific SQL queries belong in `repositories/`, NOT here.
Connects `repositories/` and entrypoints to PostgreSQL.
