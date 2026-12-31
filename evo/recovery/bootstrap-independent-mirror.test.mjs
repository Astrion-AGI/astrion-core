import test from 'node:test';
import assert from 'node:assert/strict';
import { bootstrapIndependentMirror, CANONICAL_SOURCE } from './bootstrap-independent-mirror.mjs';

const authHeader = 'Authorization: Bearer test-secret-token';

test('bootstraps and verifies an empty independent mirror without leaking auth to source clone', async () => {
  const calls = [];
  const sourceRefs = [
    ['a'.repeat(40), 'refs/heads/main'],
    ['b'.repeat(40), 'refs/heads/feature/example'],
    ['c'.repeat(40), 'refs/tags/v1.0.0']
  ];
  const listing = sourceRefs.map(([sha, ref]) => sha + '\t' + ref).join('\n');
  let pushed = false;
  const result = await bootstrapIndependentMirror({
    destinationUrl: 'https://codeberg.org/astrion-agi/astrion-core.git',
    authHeader,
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
  assert.equal(calls[0].env.GIT_CONFIG_VALUE_0, undefined);
  assert.equal(calls.find(call => call.args[0] === 'ls-remote').env.GIT_CONFIG_VALUE_0, authHeader);
  assert.equal(calls.every(call => !('MIRROR_SECRET_SHOULD_NOT_PASS' in call.env)), true);
});

test('rejects a GitHub destination because it is not an independent host', async () => {
  await assert.rejects(bootstrapIndependentMirror({
    destinationUrl: 'https://github.com/another-owner/backup.git',
    authHeader,
    execFileImpl: async () => { throw new Error('must not execute'); }
  }), /independently of GitHub/);
});

test('rejects embedded credentials in mirror URL', async () => {
  await assert.rejects(bootstrapIndependentMirror({
    destinationUrl: 'https://user:secret@codeberg.org/astrion-agi/astrion-core.git',
    authHeader,
    execFileImpl: async () => { throw new Error('must not execute'); }
  }), /must not embed credentials/);
});

test('refuses a non-empty destination before pushing', async () => {
  let pushCalled = false;
  await assert.rejects(bootstrapIndependentMirror({
    destinationUrl: 'https://codeberg.org/astrion-agi/astrion-core.git',
    authHeader,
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
