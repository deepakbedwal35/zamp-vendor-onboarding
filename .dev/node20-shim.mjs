// Local development shim: Vitest 5's error reporter uses Map.groupBy / Object.groupBy,
// which arrived in Node 21. This lets the test suite report failures on Node 20.
// Not imported by any application code; only loaded via NODE_OPTIONS when running tests locally.
if (typeof Map.groupBy !== 'function') {
  Map.groupBy = (items, keyFn) => {
    const out = new Map();
    let i = 0;
    for (const item of items) {
      const key = keyFn(item, i++);
      const bucket = out.get(key);
      if (bucket) bucket.push(item);
      else out.set(key, [item]);
    }
    return out;
  };
}
if (typeof Object.groupBy !== 'function') {
  Object.groupBy = (items, keyFn) => {
    const out = Object.create(null);
    let i = 0;
    for (const item of items) {
      const key = keyFn(item, i++);
      (out[key] ??= []).push(item);
    }
    return out;
  };
}
