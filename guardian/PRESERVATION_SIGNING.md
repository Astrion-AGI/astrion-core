# Guardian source-preservation signing and verification

The GitHub Actions preservation artifact is a seven-day transport object, not a durable backup. After an owner downloads and extracts the archive into a trusted machine, this utility verifies every file and the Git bundle, then lets the owner sign the checksum manifest using an offline Ed25519 private key.

## Key ownership

- Generate an Ed25519 key pair on an owner-controlled device that is not GitHub Actions, Supabase or the backup destination.
- Keep the private key offline and encrypted under founder control. Never put it in this repository, GitHub secrets, Codespaces, Supabase, chat or the same cloud account as the backup.
- Pin the public key and its fingerprint independently (for example, a printed/offline record). The verifier accepts an explicit public-key path and expected signer key ID; it does not trust a key supplied only by the archive.
- A key rotation requires a new independently pinned public key and a documented transition. Do not silently replace the expected identity.

## Sign after download

Extract the downloaded archive into a clean directory. Review the package metadata and secret-scan result. Then run:

```sh
node guardian/preservation-signature.mjs sign ./astrion-guardian-preservation /offline/path/astrion-guardian-private.pem founder-guardian-2026
```

The signer checks every entry in `SHA256SUMS`, checks required package files, validates repository metadata and ref inventory, and runs `git bundle verify` before creating `SHA256SUMS.sig` and `SIGNER.txt`. The private key is read from the supplied local path and is never copied into the package.

Move the encrypted archive and detached signature to an independent destination only after its account, retention, residency, access and billing terms have been verified and approved. The archive must remain encrypted at rest; this script signs integrity metadata but does not encrypt the package.

## Verify after independent download

On a separate clean machine, obtain the pinned public key independently and run:

```sh
node guardian/preservation-signature.mjs verify ./astrion-guardian-preservation /offline/path/astrion-guardian-public.pem founder-guardian-2026
```

Verification fails closed on a missing file, checksum mismatch, metadata/ref mismatch, invalid Git bundle, wrong signer identity, wrong key type or invalid signature. A checksum file alone is not authenticity: the detached Ed25519 signature is the trust anchor.

## Scope limits

This package preserves Git source history only. It excludes Supabase rows, Auth identities, Storage bytes, GitHub/Supabase secrets, OAuth credentials, DNS/domain state and other provider configuration. This utility does not create, upload, encrypt or restore a database backup. Those remain separate owner-approved recovery procedures. No preservation workflow was dispatched and no backup was downloaded or uploaded while preparing this utility.
