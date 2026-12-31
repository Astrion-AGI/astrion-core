import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runFullReplicaTransfer } from './replica-transfer.mjs';

test('full replica transfer clones all branch history into a separate directory and verifies it', async () => {
  const parent = await mkdtemp(path.join(os.tmpdir(), 'astrion-replica-'));
  const root = path.join(parent, 'astrion-core-cloudshell-worker');
  await mkdir(root);
  const calls = [];
  try {
    const result = await runFullReplicaTransfer({
      root,
      env: { PATH: '/bin', GH_TOKEN: 'must-not-pass', HOME: '/tmp' },
      execFileImpl: async (program, args, options) => {
        calls.push({ program, args, options });
        if (args[0] === 'clone') await mkdir(args.at(-1));
        if (args[0] === '-C' && args[2] === 'remote') return { stdout: 'https://github.com/Astrion-AGI/astrion-core.git\n', stderr: '' };
        if (args[0] === '-C' && args[2] === 'rev-parse' && args[3] === '--is-shallow-repository') return { stdout: 'false\n', stderr: '' };
        if (args[0] === '-C' && args[2] === 'rev-parse') return { stdout: 'a'.repeat(40) + '\n', stderr: '' };
        if (args[0] === '-C' && args[2] === 'for-each-ref') return { stdout: 'origin/main\norigin/feature\n', stderr: '' };
        if (args[0] === '-C' && args[2] === 'tag') return { stdout: 'v1.0.0\n', stderr: '' };
        if (args[0] === '-C' && args[2] === 'ls-remote') return { stdout: [['a'.repeat(40), 'refs/heads/main'], ['b'.repeat(40), 'refs/heads/feature'], ['c'.repeat(40), 'refs/tags/v1.0.0']].map(parts => parts.join(String.fromCharCode(9))).join(String.fromCharCode(10)), stderr: '' };
        return { stdout: '', stderr: '' };
      }
    });
    assert.equal(result.status, 'verified');
    assert.equal(result.fullHistory, true);
    assert.equal(result.shallowClone, false);
    assert.equal(result.existingCheckoutPreserved, true);
    assert.ok(calls[0].args.includes('--no-single-branch'));
    assert.ok(calls.every(call => !('GH_TOKEN' in call.options.env)));
    assert.equal(result.remoteBranches.includes('origin/feature'), true);
  } finally { await rm(parent, { recursive: true, force: true }); }
});

test('full replica transfer refuses to overwrite an existing destination', async () => {
  const parent = await mkdtemp(path.join(os.tmpdir(), 'astrion-replica-'));
  const root = path.join(parent, 'astrion-core-cloudshell-worker');
  const destination = path.join(parent, 'astrion-core-full-replica');
  await mkdir(root); await mkdir(destination);
  try {
    await assert.rejects(runFullReplicaTransfer({ root, execFileImpl: async () => { throw new Error('must not execute'); } }), /destination already exists/);
  } finally { await rm(parent, { recursive: true, force: true }); }
});
