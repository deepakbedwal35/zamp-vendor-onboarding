# pipeline

The nine-stage orchestrator. Each stage is persisted before the next begins, and a
stage that cannot run is recorded as not run rather than omitted.
