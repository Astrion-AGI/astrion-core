# ASTRION E.V.O. — Remote Browser Worker

**Status:** experimental, phone-first, read-only public-web inspection.

See [REMOTE-WORKER.md](./REMOTE-WORKER.md) for Android usage and safety boundaries. This isolated release does not include the local desktop browser controller.

Run tests with:

```bash
npm install --ignore-scripts --no-audit --no-fund
npm test
```

The worker runs only when manually dispatched through GitHub Actions. It does not retain sessions or perform external actions.
