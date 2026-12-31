import { promisify } from 'node:util';
import { execFile as execFileCallback } from 'node:child_process';
import path from 'node:path';
import { realpath } from 'node:fs/promises';
import { runFullReplicaTransfer } from './replica-transfer.mjs';
import { runPinnedTwitchVodResearch } from '../browser-agent/pinned-twitch-vod-task.mjs';
import { runPinnedYoutubeVideoResearch } from '../browser-agent/pinned-youtube-video-task.mjs';

const execFileDefault = promisify(execFileCallback);
const MAX_OUTPUT = 12_000;
const MAX_TASK_RESULT_OUTPUT = 16_000;
const TASKS = Object.freeze({
  inspect: [],
  recovery_check: [
    ['git', ['rev-parse', '--show-toplevel']],
    ['git', ['status', '--short', '--branch']],
    ['git', ['rev-parse', 'HEAD']],
    ['git', ['fsck', '--full', '--strict']],
    ['node', ['--version']],
    ['npm', ['--version']]
  ],
  browser_agent_tests: [['npm', ['test', '--prefix', 'evo/browser-agent']]],
  full_replica_transfer: [],
  twitch_vod_research_2973127974: [],
  youtube_video_research_ZieW_OSkuiQ: []
});

function safeEnv(source = process.env) {
  const allowed = ['PATH', 'HOME', 'LANG', 'LC_ALL', 'TMPDIR', 'CI'];
  return Object.fromEntries(allowed.filter(key => typeof source[key] === 'string').map(key => [key, source[key]]));
}

export function createCloudShellRuntime({ root, execFileImpl = execFileDefault, env = process.env } = {}) {
  if (typeof root !== 'string' || !root.trim()) throw new Error('A repository root is required.');
  const childEnv = safeEnv(env);
  let resolvedRoot;
  async function getRoot() {
    if (!resolvedRoot) resolvedRoot = await realpath(path.resolve(root));
    return resolvedRoot;
  }
  async function run(program, args, timeout = 20_000) {
    const cwd = await getRoot();
    const result = await execFileImpl(program, args, {
      cwd, env: childEnv, timeout, maxBuffer: 1024 * 1024, windowsHide: true
    });
    return String(result?.stdout || '') + String(result?.stderr || '');
  }
  return Object.freeze({
    async inspect() {
      const cwd = await getRoot();
      const top = (await run('git', ['rev-parse', '--show-toplevel'])).trim();
      if (path.resolve(top) !== cwd) throw new Error('Configured directory is not the Git repository root.');
      const [branch, commit, status, node, npm] = await Promise.all([
        run('git', ['branch', '--show-current']), run('git', ['rev-parse', 'HEAD']),
        run('git', ['status', '--porcelain', '--branch']), run('node', ['--version']), run('npm', ['--version'])
      ]);
      return {
        repositoryRoot: cwd, branch: branch.trim(), commit: commit.trim(),
        clean: status.trim().split('\n').filter(Boolean).length <= 1,
        status: status.trim(), node: node.trim(), npm: npm.trim(),
        executionMode: 'local-cloud-shell', networkAccess: 'not used by inspect', writeOperations: false
      };
    },
    async runTask(taskId) {
      if (!Object.hasOwn(TASKS, taskId)) throw new Error('Unsupported Cloud Shell task.');
      if (taskId === 'inspect') return { taskId, status: 'completed', inspection: await this.inspect(), externalWrites: false };
      if (taskId === 'twitch_vod_research_2973127974') {
        const report = await runPinnedTwitchVodResearch({ env: process.env });
        return { ...report, status: 'completed', executionMode: 'local-cloud-shell', externalWrites: false, commitsCreated: false, deployments: false };
      }
      if (taskId === 'full_replica_transfer') {
        const transfer = await runFullReplicaTransfer({ root: await getRoot(), execFileImpl, env: childEnv });
        return { taskId, status: 'completed', ...transfer, executionMode: 'local-cloud-shell', externalWrites: false, commitsCreated: false, deployments: false, approvalRequiredForWriteTasks: true };
      }
      if (taskId === 'recovery_check') {
        const cwd = await getRoot();
        const top = (await run('git', ['rev-parse', '--show-toplevel'])).trim();
        if (path.resolve(top) !== cwd) throw new Error('Configured directory is not the Git repository root.');
        const status = (await run('git', ['status', '--porcelain', '--branch'])).trim();
        if (status.split('\n').filter(Boolean).length > 1) throw new Error('Recovery check blocked: working tree is not clean.');
      }
      const results = [];
      let remainingOutput = MAX_TASK_RESULT_OUTPUT;
      for (const [program, args] of TASKS[taskId]) {
        const output = await run(program, args, taskId === 'browser_agent_tests' ? 180_000 : 30_000);
        const boundedOutput = output.slice(0, Math.min(MAX_OUTPUT, remainingOutput));
        remainingOutput -= boundedOutput.length;
        results.push({ program, args, output: boundedOutput, truncated: boundedOutput.length < output.length });
      }
      return {
        taskId, status: 'completed', results, executionMode: 'local-cloud-shell',
        externalWrites: false, commitsCreated: false, deployments: false,
        approvalRequiredForWriteTasks: true
      };
    }
  });
}
export const CLOUD_SHELL_TASK_IDS = Object.freeze(Object.keys(TASKS));
