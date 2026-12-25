export async function runCancellableBrowserOperation({ signal, page, clearApprovals = () => {}, operation }) {
  if (typeof operation !== "function") throw new Error("A browser operation callback is required.");
  signal?.throwIfAborted();
  let cancelled = false;
  let rejectAbort;
  const abortPromise = new Promise((_, reject) => { rejectAbort = reject; });
  const abort = () => {
    cancelled = true;
    clearApprovals();
    try {
      if (page && !page.isClosed()) void page.close().catch(() => {});
    } catch {}
    rejectAbort(signal?.reason || new Error("Browser operation was cancelled."));
  };
  signal?.addEventListener("abort", abort, { once: true });
  try {
    const pendingOperation = Promise.resolve().then(operation);
    const result = signal ? await Promise.race([pendingOperation, abortPromise]) : await pendingOperation;
    signal?.throwIfAborted();
    if (cancelled) throw signal?.reason || new Error("Browser operation was cancelled.");
    return result;
  } finally {
    signal?.removeEventListener("abort", abort);
  }
}
