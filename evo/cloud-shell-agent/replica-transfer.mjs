import { promisify } from 'node:util';
import path from 'node:path';
import { lstat, realpath } from 'node:fs/promises';

const execDefault = promisify((await import('node:child_process')).execFile);
const REPOSITORY_URL = 'https://github.com/Astrion-AGI/astrion-core.git';
const REPOSITORY_NAME = 'astrion-core-full-replica';
const MAX_OUTPUT = 6000;

function safeEnv(source = process.env) {
  const allowed = ['PATH', 'HOME', 'LANG', 'LC_ALL', 'TMPDIR', 'CI'];
  return Object.fromEntries(allowed.filter(key => typeof source[key] === 'string').map(key => [key, source[key]]));
}

export async function runFullReplicaTransfer({ root, execFileImpl = execDefault, env = process.env } = {}) {
  if (typeof root !== 'string' || !root.trim()) throw new Error('A repository root is required.');
  const sourceRoot = await realpath(path.resolve(root));
  const destination = path.join(path.dirname(sourceRoot), REPOSITORY_NAME);
  try {
    await lstat(destination);
    throw new Error('Replica transfer blocked: destination already exists. Existing data was not changed.');
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  const childEnv = safeEnv(env);
  async function run(program, args, timeout = 60_000) {
    const result = await execFileImpl(program, args, {
      cwd: path.dirname(sourceRoot), env: childEnv, timeout,
      maxBuffer: 2 * 1024 * 1024, windowsHide: true
    });
    return (String(result?.stdout || '') + String(result?.stderr || '')).slice(0, MAX_OUTPUT);
  }

  await run('git', ['clone', '--no-single-branch', '--origin', 'origin', '--', REPOSITORY_URL, destination], 300_000);
  const [remote, main, branches, tags, integrity] = await Promise.all([
    run('git', ['-C', destination, 'remote', 'get-url', 'origin']),
    run('git', ['-C', destination, 'rev-parse', 'refs/remotes/origin/main']),
    run('git', ['-C', destination, 'for-each-ref', '--format=%(refname:short)', 'refs/remotes/origin']),
    run('git', ['-C', destination, 'tag', '--list']),
    run('git', ['-C', destination, 'fsck', '--full', '--strict'], 120_000)
  ]);
  if (remote.trim() !== REPOSITORY_URL) throw new Error('Replica verification failed: origin URL does not match the canonical repository.');
  if (!/^[a-f0-9]{40}$/i.test(main.trim())) throw new Error('Replica verification failed: origin/main is missing or invalid.');
  const branchNames = branches.trim().split('\n').filter(Boolean);
  if (!branchNames.includes('origin/main')) throw new Error('Replica verification failed: origin/main is absent from fetched refs.');
  const fsckOutput = integrity.trim();
  if (fsckOutput) throw new Error('Replica verification failed: git fsck reported object errors: ' + fsckOutput.slice(0, 1000));
  return {
    status: 'verified',
    repository: 'Astrion-AGI/astrion-core',
    destination,
    origin: remote.trim(),
    mainCommit: main.trim(),
    remoteBranches: branchNames,
    tags: tags.trim().split('\n').filter(Boolean),
    fullHistory: true,
    shallowClone: false,
    integrityCheck: 'git fsck --full --strict passed',
    existingCheckoutPreserved: true,
    note: 'This verifies the Git repository history, branches and tags. Git LFS payloads and external secrets are not included.'
  };
}
