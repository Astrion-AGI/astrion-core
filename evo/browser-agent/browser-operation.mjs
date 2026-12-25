export async function runCancellableBrowserOperation({ signal, page, clearApprovals = () => {}, operation }) {
  if (typeof operation !== "function") throw new Error("A browser operation callback is required.");
  signal?.throwIfAborted();
  let cancelled = false;
  const abort = () => {
    cancelled = true;
    clearApprovals();
    try {
      if (page && !page.isClosed()) void page.close().catch(() => {});
    } catch {}
  };
  signal?.addEventListener("abort", abort, { once: true });
  try {
    const result = await operation();
    signal?.throwIfAborted();
    if (cancelled) throw signal?.reason || new Error("Browser operation was cancelled.");
    return result;
  } finally {
    signal?.removeEventListener("abort", abort);
  }
}
