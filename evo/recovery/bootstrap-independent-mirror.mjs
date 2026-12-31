import { promisify } from 'node:util';
import { execFile as execFileCallback } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const execDefault = promisify(execFileCallback);
export const CANONICAL_SOURCE = 'https://github.com/Astrion-AGI/astrion-core.git';
const MAX_OUTPUT = 2000;

function safeEnv(source = process.env, sshCommand) {
  const allowed = ['PATH', 'HOME', 'LANG', 'LC_ALL', 'TMPDIR', 'CI'];
  const result = Object.fromEntries(allowed.filter(key => typeof source[key] === 'string').map(key => [key, source[key]]));
  if (sshCommand) result.GIT_SSH_COMMAND = sshCommand;
  return result;
}

function validateDestination(value) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('ASTRION_MIRROR_URL is required.');
  let url;
  try { url = new URL(value); } catch { throw new Error('Mirror URL must be an ssh:// URL.'); }
  if (url.protocol !== 'ssh:' || url.username !== 'git' || url.password || url.search || url.hash || (url.port && url.port !== '22')) {
    throw new Error('Mirror URL must use ssh://git@host/path, port 22, without embedded credentials, query parameters, or fragments.');
  }
  if (!url.hostname || !url.pathname || url.pathname === '/') throw new Error('Mirror URL must identify a repository path.');
  const host = url.hostname.toLowerCase();
  if (host === 'github.com' || host.endsWith('.github.com') || host === 'githubusercontent.com' || host.endsWith('.githubusercontent.com')) {
    throw new Error('The recovery mirror must be hosted independently of GitHub.');
  }
  return url.toString().replace(/\/$/, '');
}

function validateKnownHosts(value, hostname) {
  if (typeof value !== 'string' || !value.trim()) throw new Error('ASTRION_MIRROR_KNOWN_HOSTS is required; host keys must be pinned and verified from the host provider.');
  const lines = value.split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('#'));
  const matches = lines.some(line => {
    const fields = line.split(/\s+/);
    return fields.length >= 3 && fields[0].split(',').includes(hostname) && /^(ssh-|ecdsa-|sk-)/.test(fields[1]) && /^[A-Za-z0-9+/]+={0,2}$/.test(fields[2]);
  });
  if (!matches) throw new Error('ASTRION_MIRROR_KNOWN_HOSTS must contain a verified host-key entry for ' + hostname + '.');
  return lines.join('\n') + '\n';
}

function parseRefs(value) {
  return String(value || '').trim().split('\n').filter(Boolean).map(line => {
    const [sha, ref] = line.split('\t');
    if (!/^[a-f0-9]{40,64}$/i.test(sha || '') || !ref) throw new Error('Remote returned an invalid Git ref advertisement.');
    return [ref, sha.toLowerCase()];
  }).sort(([a], [b]) => a.localeCompare(b));
}

export async function bootstrapIndependentMirror({
  destinationUrl = process.env.ASTRION_MIRROR_URL,
  privateKey = process.env.ASTRION_MIRROR_SSH_PRIVATE_KEY,
  knownHosts = process.env.ASTRION_MIRROR_KNOWN_HOSTS,
  execFileImpl = execDefault,
  env = process.env
} = {}) {
  const destination = validateDestination(destinationUrl);
  if (typeof privateKey !== 'string' || !privateKey.includes('-----BEGIN') || !privateKey.includes('PRIVATE KEY-----')) {
    throw new Error('ASTRION_MIRROR_SSH_PRIVATE_KEY must contain the project-scoped SSH deploy private key stored as a secret.');
  }
  const hostname = new URL(destination).hostname;
  if (hostname === new URL(CANONICAL_SOURCE).hostname) throw new Error('The mirror host must be independent.');
  const pinnedHosts = validateKnownHosts(knownHosts, hostname);
  const parent = await mkdtemp(path.join(os.tmpdir(), 'astrion-independent-mirror-'));
  const mirrorPath = path.join(parent, 'astrion-core.git');
  const keyPath = path.join(parent, 'deploy-key');
  const knownHostsPath = path.join(parent, 'known-hosts');
  const sshCommand = ['ssh', '-F', '/dev/null', '-i', keyPath, '-o IdentitiesOnly=yes', '-o StrictHostKeyChecking=yes', '-o BatchMode=yes', '-o PasswordAuthentication=no', '-o UserKnownHostsFile=' + knownHostsPath].join(' ');
  const baseEnv = safeEnv(env);
  const authEnv = safeEnv(env, sshCommand);
  async function run(args, { authenticated = false, timeout = 180_000 } = {}) {
    const result = await execFileImpl('git', args, {
      cwd: parent, env: authenticated ? authEnv : baseEnv,
      timeout, maxBuffer: 4 * 1024 * 1024, windowsHide: true
    });
    const output = String(result?.stdout || '') + String(result?.stderr || '');
    return output.slice(0, MAX_OUTPUT);
  }
  try {
    await writeFile(keyPath, privateKey.endsWith('\n') ? privateKey : privateKey + '\n', { mode: 0o600, flag: 'wx' });
    await writeFile(knownHostsPath, pinnedHosts, { mode: 0o600, flag: 'wx' });
    await run(['clone', '--bare', '--no-single-branch', '--', CANONICAL_SOURCE, mirrorPath]);
    const integrity = await run(['-C', mirrorPath, 'fsck', '--full', '--strict'], { timeout: 120_000 });
    if (integrity.trim()) throw new Error('Source integrity check failed: ' + integrity.slice(0, 500));
    const local = parseRefs(await run(['-C', mirrorPath, 'for-each-ref', '--format=%(objectname)%09%(refname)']));
    if (!local.some(([ref]) => ref === 'refs/heads/main')) throw new Error('Canonical source is missing refs/heads/main.');
    const advertised = parseRefs(await run(['ls-remote', '--refs', destination], { authenticated: true }));
    if (advertised.length) throw new Error('Mirror destination is not empty. Refusing to overwrite or delete existing data.');
    await run(['-C', mirrorPath, 'push', '--mirror', destination], { authenticated: true, timeout: 180_000 });
    const verified = parseRefs(await run(['ls-remote', '--refs', destination], { authenticated: true }));
    if (JSON.stringify(local) !== JSON.stringify(verified)) throw new Error('Post-push verification failed: destination refs differ from the source mirror.');
    return {
      status: 'verified',
      source: 'Astrion-AGI/astrion-core',
      destinationHost: hostname,
      refsVerified: verified.length,
      mainCommit: local.find(([ref]) => ref === 'refs/heads/main')?.[1],
      integrity: 'git fsck --full --strict passed',
      destinationWasEmpty: true,
      secretsWrittenToRepository: false,
      note: 'Full Git refs and object history were mirrored. Git LFS payloads, submodule contents, external secrets and hosted artifacts require separate backup procedures.'
    };
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  bootstrapIndependentMirror().then(result => {
    process.stdout.write(JSON.stringify(result, null, 2) + '\\n');
  }).catch(error => {
    process.stderr.write(JSON.stringify({ status: 'blocked', error: String(error?.message || error).slice(0, 500) }) + '\\n');
    process.exitCode = 1;
  });
}
