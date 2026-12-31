import test from 'node:test';
import assert from 'node:assert/strict';
import { bootstrapIndependentMirror, CANONICAL_SOURCE } from './bootstrap-independent-mirror.mjs';

const privateKey = '-----BEGIN OPENSSH PRIVATE KEY-----\ntest-key-material\n-----END OPENSSH PRIVATE KEY-----';
const knownHosts = 'gitlab.com ssh-ed25519 QUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUE=';

test('bootstraps and verifies an empty SSH mirror with pinned host key and isolated credentials', async () => {
  const calls = [];
  const sourceRefs = [
    ['a'.repeat(40), 'refs/heads/main'],
    ['b'.repeat(40), 'refs/heads/feature/example'],
    ['c'.repeat(40), 'refs/tags/v1.0.0']
  ];
  const listing = sourceRefs.map(([sha, ref]) => sha + '\t' + ref).join('\n');
  let pushed = false;
  const result = await bootstrapIndependentMirror({
    destinationUrl: 'ssh://git@gitlab.com/astrion-group2/astrion-core-mirror.git',
    privateKey, knownHosts,
    env: { PATH: '/bin', HOME: '/tmp', MIRROR_SECRET_SHOULD_NOT_PASS: 'no' },
    execFileImpl: async (program, args, options) => {
      calls.push({ program, args, env: options.env });
      if (args[0] === 'clone') return { stdout: '', stderr: '' };
      if (args.includes('fsck')) return { stdout: '', stderr: '' };
      if (args.includes('for-each-ref')) return { stdout: listing, stderr: '' };
      if (args[0] === 'ls-remote') return { stdout: pushed ? listing : '', stderr: '' };
      if (args.includes('push')) { pushed = true; return { stdout: '', stderr: '' }; }
      throw new Error('Unexpected git command: ' + args.join(' '));
    }
  });
  assert.equal(result.status, 'verified');
  assert.equal(result.refsVerified, 3);
  assert.equal(result.destinationWasEmpty, true);
  assert.equal(result.mainCommit, 'a'.repeat(40));
  assert.equal(calls[0].args.at(-2), CANONICAL_SOURCE);
  assert.ok(calls[0].args.includes('--bare'));
  assert.ok(calls[0].args.includes('--no-single-branch'));
  assert.equal(calls[0].env.GIT_SSH_COMMAND, undefined);
  const destinationCalls = calls.filter(call => call.args[0] === 'ls-remote' || call.args.includes('push'));
  assert.ok(destinationCalls.every(call => call.env.GIT_SSH_COMMAND.includes('StrictHostKeyChecking=yes')));
  assert.ok(destinationCalls.every(call => call.env.GIT_SSH_COMMAND.includes('IdentitiesOnly=yes')));
  assert.ok(destinationCalls.every(call => call.env.GIT_SSH_COMMAND.includes('UserKnownHostsFile=')));
  assert.equal(calls.every(call => !('MIRROR_SECRET_SHOULD_NOT_PASS' in call.env)), true);
});

test('rejects a GitHub destination because it is not an independent host', async () => {
  await assert.rejects(bootstrapIndependentMirror({
    destinationUrl: 'ssh://git@github.com/another-owner/backup.git',
    privateKey, knownHosts,
    execFileImpl: async () => { throw new Error('must not execute'); }
  }), /independently of GitHub/);
});

test('rejects HTTPS and embedded credentials instead of silently weakening SSH', async () => {
  await assert.rejects(bootstrapIndependentMirror({
    destinationUrl: 'https://gitlab.com/group/project.git',
    privateKey, knownHosts,
    execFileImpl: async () => { throw new Error('must not execute'); }
  }), /ssh:\/\//);
  await assert.rejects(bootstrapIndependentMirror({
    destinationUrl: 'ssh://git:secret@gitlab.com/group/project.git',
    privateKey, knownHosts,
    execFileImpl: async () => { throw new Error('must not execute'); }
  }), /without embedded credentials/);
});

test('requires a pinned known-hosts entry for the destination host', async () => {
  await assert.rejects(bootstrapIndependentMirror({
    destinationUrl: 'ssh://git@gitlab.com/group/project.git',
    privateKey, knownHosts: 'other.example ssh-ed25519 QUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUE=',
    execFileImpl: async () => { throw new Error('must not execute'); }
  }), /verified host-key entry for gitlab.com/);
});

test('refuses a non-empty destination before pushing', async () => {
  let pushCalled = false;
  await assert.rejects(bootstrapIndependentMirror({
    destinationUrl: 'ssh://git@gitlab.com/group/project.git',
    privateKey, knownHosts,
    execFileImpl: async (program, args) => {
      if (args.includes('fsck')) return { stdout: '', stderr: '' };
      if (args.includes('for-each-ref')) return { stdout: 'a'.repeat(40) + '\trefs/heads/main\n', stderr: '' };
      if (args[0] === 'ls-remote') return { stdout: 'b'.repeat(40) + '\trefs/heads/old\n', stderr: '' };
      if (args.includes('push')) pushCalled = true;
      return { stdout: '', stderr: '' };
    }
  }), /destination is not empty/);
  assert.equal(pushCalled, false);
});
