# E.V.O. Codespaces lifecycle control

E.V.O. can inspect and start, stop, or restart only the Codespace that hosts the current E.V.O. process. The server verifies that the Codespace belongs to the configured Astrion repository before every lifecycle operation.

## Required secret

Add a Codespaces user secret named `ASTRION_CODESPACES_TOKEN`, available to `Astrion-AGI/astrion-core`.

Use a fine-grained personal access token restricted to this repository and grant only:

- **Repository permissions → Codespaces lifecycle admin: Read and write**
- **Repository permissions → Codespaces metadata: Read-only** (for status inspection)

GitHub documents the lifecycle permission for the start/stop endpoints: https://docs.github.com/en/rest/codespaces/codespaces

Do not paste the token into chat, source files, command lines, or dashboard fields. Store it only as an encrypted Codespaces secret. Restart the Codespace after adding or changing the secret so the E.V.O. process receives it.

## Dashboard

After E.V.O. starts, open the dashboard and sign in. The **GitHub Codespaces lifecycle** panel reports whether the integration is configured and displays the current Codespace state. Start, stop, and restart each require a separate browser confirmation.

## Remote E.V.O. command queue

The existing authenticated Supabase command worker also accepts:

- `codespaces_status`
- `codespaces_start`
- `codespaces_stop`
- `codespaces_restart`

Only queue a lifecycle command when the owner explicitly requested that operation. Stopping or restarting the current Codespace interrupts the browser agent and worker until GitHub starts it again.

## Safety

- No delete, export, publish, rebuild, or create-Codespace endpoint is exposed.
- The Codespace name comes from the server environment, never from a browser-supplied request.
- The repository owner/name are fixed by server configuration.
- The server verifies the returned repository before acting.
- The GitHub credential is never returned in API responses or logs.
- The existing read-only GitHub App credential is not reused for lifecycle writes.
