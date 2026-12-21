# ASTRION Mission Control — concept preview

Open the standalone [Mission Control interface](./mission-control.html).

This is a responsive, bilingual (English/French) visual concept for a future supervised ASTRION operations console. It includes:
- Specialist constellation: Oracle, Forge, Atlas and Aegis.
- A synthetic task stream and illustrative operating metrics.
- A human approval gate and trust/safety indicators.
- A local-only sandbox interaction that adds a synthetic task to the display.
- Device-local clock and responsive mobile layout.

## Important status

This is a static concept, not a live control plane. Every metric, agent status, task and audit event is illustrative. The sandbox button changes only the current page's local display. It makes no network requests and cannot access connected accounts, credentials, the Supabase queue or deployed workers.

The design intentionally shows dry-run mode, approval requirements and blocked external actions. Do not present this page as proof of live agent execution.
