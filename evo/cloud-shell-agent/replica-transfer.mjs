import { promisify } from 'node:util';
import { execFile as execFileCallback } from 'node:child_process';
import path from 'node:path';
import { lstat, realpath } from 'node:fs/promises';

const execDefault = promisify(execFileCallback);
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

  await run('git', ['clone', '--no-single-branch', '--no-recurse-submodules', '--origin', 'origin', '--', REPOSITORY_URL, destination], 180_000);
  const [remote, main, branches, tags, integrity, shallow, advertisedRefs] = await Promise.all([
    run('git', ['-C', destination, 'remote', 'get-url', 'origin']),
    run('git', ['-C', destination, 'rev-parse', 'refs/remotes/origin/main']),
    run('git', ['-C', destination, 'for-each-ref', '--format=%(refname:short)', 'refs/remotes/origin']),
    run('git', ['-C', destination, 'tag', '--list']),
    run('git', ['-C', destination, 'fsck', '--full', '--strict'], 90_000),
    run('git', ['-C', destination, 'rev-parse', '--is-shallow-repository']),
    run('git', ['-C', destination, 'ls-remote', '--heads', '--tags', 'origin'])
  ]);
  if (remote.trim() !== REPOSITORY_URL) throw new Error('Replica verification failed: origin URL does not match the canonical repository.');
  if (!/^[a-f0-9]{40}$/i.test(main.trim())) throw new Error('Replica verification failed: origin/main is missing or invalid.');
  const branchNames = branches.trim().split('\n').filter(Boolean);
  if (!branchNames.includes('origin/main')) throw new Error('Replica verification failed: origin/main is absent from fetched refs.');
  const fsckOutput = integrity.trim();
  if (fsckOutput) throw new Error('Replica verification failed: git fsck reported object errors: ' + fsckOutput.slice(0, 1000));
  if (shallow.trim() !== 'false') throw new Error('Replica verification failed: the clone is shallow; full history is required.');
  const advertised = advertisedRefs.trim().split('\\n').filter(Boolean).map(line => line.split('\\t')[1]);
  const expectedBranches = advertised.filter(ref => ref.startsWith('refs/heads/')).map(ref => ref.slice('refs/heads/'.length)).sort();
  const actualBranches = branchNames.filter(name => name.startsWith('origin/') && name !== 'origin/HEAD').map(name => name.slice('origin/'.length)).sort();
  const expectedTags = advertised.filter(ref => ref.startsWith('refs/tags/') && !ref.endsWith('^{}')).map(ref => ref.slice('refs/tags/'.length)).sort();
  const actualTags = tags.trim().split('\\n').filter(Boolean).sort();
  if (JSON.stringify(expectedBranches) !== JSON.stringify(actualBranches) || JSON.stringify(expectedTags) !== JSON.stringify(actualTags)) {
    throw new Error('Replica verification failed: fetched branch or tag refs do not match the canonical remote advertisement.');
  }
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
    remoteRefsMatched: true,
    integrityCheck: 'git fsck --full --strict passed',
    existingCheckoutPreserved: true,
    note: 'This verifies full Git history, all advertised branches and tags, and object integrity. Git LFS payloads, submodule contents and external secrets are not included.'
  };
}
