# backend/api/src/pipeline/stages

Individual pipeline stage implementations, numbered `01` through `08`.
Key files: `01_intake.js` through `08_merchant_message.js`.
Cross-stage orchestration belongs in `runPipeline.js`, NOT here.
Called sequentially by `pipeline/runPipeline.js`.
