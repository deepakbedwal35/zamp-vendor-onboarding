# backend/api/src/pipeline

8-stage onboarding verification pipeline runner and stage modules.
Key files: `runPipeline.js` and `stages/01_intake.js`.. `08_merchant_message.js`.
HTTP handling and queue polling do NOT belong here.
Called by `jobs/worker.js`; uses `@onboard/rules`, `clients/ai.js`, and `repositories/`.
