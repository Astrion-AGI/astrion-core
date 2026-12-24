# E.V.O. Codespaces lifecycle control

E.V.O. can inspect and start, stop, or restart only the Codespace that hosts the current E.V.O. process. The server verifies that the Codespace belongs to the configured Astrion repository before every lifecycle operation.

## Required secret

Add one repository Actions secret named `ASTRION_CODESPACES_TOKEN` in `Astrion-AGI/astrion-core`. The hosted controller is already configured for the active E.V.O. Codespace `probable-space-goggles` (`probable-space-goggles-r7v5gv79wpq5c55qw`).

Use a fine-grained personal access token restricted to this repository and grant only:

- **Repository permissions → Codespaces: Read-only** (for `GET /user/codespaces/{name}` status inspection)
- **Repository permissions → Codespaces lifecycle admin: Read and write** (for start/stop operations)

GitHub documents the lifecycle permission for the start/stop endpoints: https://docs.github.com/en/rest/codespaces/codespaces

Do not paste the token into chat, source files, command lines, or dashboard fields. Store it only as the encrypted repository Actions secret. The Codespace name is configured in the workflow and is not a credential. The running Codespace still receives its Supabase credentials through its existing Codespaces secrets.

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


## Hosted controller and automatic wake-up

The GitHub Actions hosted controller runs every five minutes. It claims only Codespaces lifecycle commands; it cannot consume or steal coding/browser tasks from the Codespace worker. When an authenticated owner queues a workspace or engineering task, the database transaction queues a `codespaces_start` command before the task. The hosted controller starts the configured Codespace if needed. The Codespace `postStartCommand` then launches the local E.V.O. command worker, which consumes and executes the queued task in the actual Codespace.

Required Actions configuration: `ASTRION_CODESPACES_TOKEN` (fine-grained token scoped to this repository with Codespaces lifecycle admin read/write and Codespaces metadata read-only) and `ASTRION_CODESPACE_NAME` (the exact Codespace name). Until this secret exists, the hosted workflow skips its controller step and leaves queued lifecycle and workspace commands untouched. Once the secret is added, the next five-minute run can process the pending start request automatically. No token is required in chat or in source files.
