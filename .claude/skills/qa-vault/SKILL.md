---
name: qa-vault
description: Start the BladeVault dev server against a disposable temporary vault for manual QA that writes, imports, restores or deletes data. Never touches the real vault.
disable-model-invocation: true
argument-hint: '[port] (default 3005)'
---

# QA against a disposable vault

Use this for any manual check that writes data. Live UI review of the real vault stays on the `dev` launch config (port 3000, read-only) — see `AGENTS.md` → Collection data safety.

## Steps

1. **Pick the port.** Use `$ARGUMENTS` if given, otherwise `3005`. Never use `3000` (reserved for the real-vault dev server). Check it is free: `lsof -nP -iTCP:<port> -sTCP:LISTEN`. If busy, ask before stopping anything.

2. **Create the vault.** Make an empty folder in the session scratchpad directory (or `mktemp -d -t bladevault-qa` if there is none). Never reuse a folder that already holds a `bladevault.sqlite` you didn't create in this session.

3. **Start the server** with Bash `run_in_background`, from the worktree root:

   ```bash
   BLADEVAULT_DATA_DIR="<qa-dir>" npm run dev -- -p <port>
   ```

   Do not use `npm run desktop:dev` — it overrides the data directory internally. Do not use `preview_start` with the `dev` config — it cannot pass the env var.

4. **Verify isolation before any write.** Once the server answers:

   ```bash
   curl -s -m 10 http://127.0.0.1:<port>/api/settings
   ```

   Confirm `localDataPath` is the QA folder and `dataDirManagedByEnv` is `true`. If not, stop the server and report — do not continue.

5. **Seed data if needed** through the app's own UI or API on `127.0.0.1:<port>`. For price/scrape QA use `example.com`, `example.org` or `example.net` hosts — `*.example` DNS failures register as an outage and hold all checks.

6. **Run the QA** in the browser at `http://127.0.0.1:<port>`.

7. **Clean up** when done: stop the background server, then delete only the QA folder created in step 2. Report the port, folder and what was checked.
