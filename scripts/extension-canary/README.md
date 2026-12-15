# Extension canary

Copilot CLI updates itself, so an update can break the bundled extensions
(`extensions/`) or the rotation launcher without any change in this repository.
The canary catches that early.

| Check | What it proves | Cost | When it runs |
|---|---|---|---|
| `contract.mjs` | Every SDK method, event, export and launch flag the extensions and `rotate.sh` use still exists in the installed CLI | Free, about 6 s | Daily on this Mac, and daily plus on every PR in GitHub Actions against the newest published CLI |
| `live.mjs` | A real throwaway session loads the extensions and can start, receive a prompt, self-compact, reload and receive again, run autopilot, and rotate | About 10 cheap-model requests (`claude-haiku-4.5`), about 2 to 3 minutes | On this Mac, once per new CLI version |

`canary.mjs` runs both. A failed live test gets one retry on a later day, then
waits for a new CLI version or `--force`. You hear about it only when the set
of problems changes: a Mac notification, plus mailbox mail when `--mail-to` is
set, on the first failure and again on recovery.

## Use

```sh
node scripts/extension-canary/canary.mjs install --mail-to mike   # daily at 09:15 via launchd
node scripts/extension-canary/canary.mjs status
node scripts/extension-canary/canary.mjs run --force              # run everything now
node scripts/extension-canary/canary.mjs uninstall
```

Other `run` flags: `--skip-live`, `--no-notify`, `--model M`, `--copilot BIN`.
`install` takes `--at HH:MM` and records the absolute paths of `node`, this
script and `copilot`, so install from the checkout you want the job to use.

State, run records (last 30) and the launchd log live in
`~/.copilot/extension-canary/` (override with `EXTENSION_CANARY_HOME`). A
failed live run keeps its evidence directory, named in the run record and the
alert, with `live.log` and the final terminal screen; a passing run deletes
its throwaway sessions.

## When it fails

- **Contract failure:** the message names the missing method, event, export
  or flag and the files that use it. Update those files for the new CLI.
- **Live failure:** read `live.log` in the evidence directory. Each step logs
  its start, result and any request receipt.
