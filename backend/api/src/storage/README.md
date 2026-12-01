# backend/api/src/storage

Content-addressed PDF storage (SHA-256 hashing over Postgres `document_files`).
Key file: `storage.js` (`putFile`, `getFile`).
Direct SQL queries belong in `repositories/files.js`, NOT here.
Used by `services/applications.js`, `services/review.js`, and `pipeline/runPipeline.js`.
