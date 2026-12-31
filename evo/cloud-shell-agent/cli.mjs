#!/usr/bin/env node
import { createCloudShellRuntime } from './runtime.mjs';

const action = process.argv[2] || 'inspect';
const runtime = createCloudShellRuntime({ root: process.env.ASTRION_REPO_ROOT || process.cwd() });
try {
  const result = action === 'inspect' ? await runtime.inspect() : await runtime.runTask(action);
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
} catch (error) {
  process.stderr.write(JSON.stringify({ status: 'blocked', error: String(error?.message || error) }, null, 2) + '\n');
  process.exitCode = 1;
}
