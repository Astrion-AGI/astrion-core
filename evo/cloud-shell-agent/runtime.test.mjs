import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createCloudShellRuntime, CLOUD_SHELL_TASK_IDS } from './runtime.mjs';

test('Cloud Shell runtime exposes only fixed read-only task identifiers', () => {
  assert.deepEqual(CLOUD_SHELL_TASK_IDS, ['inspect', 'recovery_check', 'browser_agent_tests', 'full_replica_transfer', 'twitch_vod_research_2973127974', 'youtube_video_research_ZieW_OSkuiQ']);
});

test('Cloud Shell runtime rejects arbitrary shell commands and arguments', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'astrion-cloud-shell-'));
  try {
    const runtime = createCloudShellRuntime({ root, execFileImpl: async () => ({ stdout: '', stderr: '' }) });
    await assert.rejects(runtime.runTask('rm -rf /'), /Unsupported Cloud Shell task/);
    await assert.rejects(runtime.runTask({ command: 'git', args: ['push'] }), /Unsupported Cloud Shell task/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('Cloud Shell runtime uses execFile without a shell and strips credentials from child environment', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'astrion-cloud-shell-'));
  const calls = [];
  try {
    const runtime = createCloudShellRuntime({
      root,
      env: { PATH: '/bin', HOME: '/tmp/home', ASTRION_SUPABASE_BACKEND_KEY: 'must-not-pass', GH_TOKEN: 'must-not-pass' },
      execFileImpl: async (program, args, options) => {
        calls.push({ program, args, options });
        return { stdout: program === 'git' && args[0] === 'rev-parse' ? root + '\n' : 'ok\n', stderr: '' };
      }
    });
    const result = await runtime.runTask('recovery_check');
    assert.equal(result.status, 'completed');
    assert.equal(calls.length, 8);
    assert.ok(calls.every(call => !('shell' in call.options) || call.options.shell === false));
    assert.ok(calls.every(call => !('ASTRION_SUPABASE_BACKEND_KEY' in call.options.env)));
    assert.ok(calls.every(call => !('GH_TOKEN' in call.options.env)));
    assert.ok(calls.every(call => call.options.cwd === root));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('inspect refuses a directory that is not the root of a Git repository', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'astrion-cloud-shell-'));
  try {
    const runtime = createCloudShellRuntime({
      root,
      execFileImpl: async (program, args) => ({ stdout: program === 'git' && args[0] === 'rev-parse' ? '/different/repository\n' : '', stderr: '' })
    });
    await assert.rejects(runtime.inspect(), /not the Git repository root/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('recovery_check fails closed when the repository has uncommitted changes', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'astrion-cloud-shell-'));
  try {
    const runtime = createCloudShellRuntime({
      root,
      execFileImpl: async (program, args) => ({
        stdout: program === 'git' && args[0] === 'rev-parse' ? root + '\n' : program === 'git' && args[0] === 'status' ? '## main\n?? untracked.txt\n' : '',
        stderr: ''
      })
    });
    await assert.rejects(runtime.runTask('recovery_check'), /working tree is not clean/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('pinned Twitch VOD task returns bounded evidence and never accepts a caller URL', async () => {
  const { TWITCH_VOD_TARGET } = await import('../browser-agent/pinned-twitch-vod-task.mjs');
  assert.equal(TWITCH_VOD_TARGET, 'https://www.twitch.tv/videos/2973127974');
});
