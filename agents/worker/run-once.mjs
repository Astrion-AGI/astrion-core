import { pathToFileURL } from "node:url";
import { SupabaseTaskQueue } from "./supabase-queue.mjs";
import { processNextTask } from "./worker.mjs";

export async function runOnce(env = process.env) {
  const url = env.SUPABASE_URL;
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
  const workerId = env.ASTRION_WORKER_ID;
  if (!url || !serviceKey || !workerId) {
    throw new Error("Set SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and ASTRION_WORKER_ID in the server environment.");
  }
  const queue = new SupabaseTaskQueue({ url, serviceKey });
  return processNextTask({ queue, workerId });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runOnce()
    .then(result => {
      // Deliberately omit task payloads and secrets from console output.
      process.stdout.write(`${JSON.stringify(result)}\n`);
    })
    .catch(error => {
      process.stderr.write(`ASTRION worker failed: ${error.message}\n`);
      process.exitCode = 1;
    });
}
