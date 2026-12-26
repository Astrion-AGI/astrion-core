let lastHostTimestamp = 0;

/** Assign a process-wide, strictly increasing host event timestamp. */
export function nextHostTimestamp() {
  const timestamp = Math.max(Date.now(), lastHostTimestamp + 1);
  lastHostTimestamp = timestamp;
  return new Date(timestamp).toISOString();
}

/** Advance the host clock when authenticated event history is restored. */
export function observeHostTimestamp(value) {
  if (typeof value !== "string") throw new TypeError("Restored host timestamp must be a string.");
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) throw new TypeError("Restored host timestamp is invalid.");
  lastHostTimestamp = Math.max(lastHostTimestamp, timestamp);
  return value;
}
