# stages

One file per stage, numbered in the order they run. Each returns Checks; the
orchestrator persists them. The rules do the deciding — a stage only gathers what a
rule needs and records what it answered.
