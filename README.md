# Amp Box management and cost

Report my Amp Boxes with their status, run schedule, deployments, deployed commit and projected 30-day cost, and, only when an input names a box or deployment, deploy to it, restart its services or stop it, then read the result back.

Version 2 also shows each box's **run schedule** (the daily window it runs in), and, only for a box a run names and only when the run also says `approve: true`, sets or clears that schedule and reads it back.

## For the user

Your builder will give you a one-line command to run it. It asks for the values below.

| What to enter | Kind | Default |
|---|---|---|
| List only boxes that are running. | boolean | `false` |
| A deployment as namespace/box/deployment whose last service log lines to show; empty for none. | string | empty |
| How many log lines to show for logs or after a restart. | integer | `15` |
| A deployment as namespace/box/deployment whose services to restart, then show its last log lines; empty for none. | string | empty |
| A box as namespace/box to stop, then read its status back; empty for none. | string | empty |
| A deployment as namespace/box/deployment to deploy the current commit of checkout to; empty for none. | string | empty |
| Absolute path of the git checkout to deploy from; a deploy without it is refused. | string | empty |
| A box as namespace/box whose run schedule to set or clear; empty for none. | string | empty |
| The time the box starts each day, as HH:MM. | string | empty |
| The time it stops each day, as HH:MM (earlier than the start runs overnight). | string | empty |
| The weekdays, such as mon-fri or sat,sun; empty for every day. | string | empty |
| The time zone, such as Europe/London. | string | empty |
| Remove the box's schedule, so it runs all the time. | boolean | `false` |
| Actually make the schedule change. Without it, the run only says what it would change. | boolean | `false` |

**You get:** Each Amp Box with its status (running or stopped), size, schedule, deployments with their deployed commit, and projected 30-day cost worked out from its size, schedule and running state (a box stopped by hand costs $0; a box with a run schedule shows "unknown", even when stopped by hand), and the total; "No Amp boxes available" when there are none. When an action input is given, also what that action did and the box or deployment status read back. Log lines are shown in the run log only and never stored.

### How the cost is worked out

The amp CLI doesn't report a box's cost, so the projected cost for 30 days comes
from its size, at Amp's published prices: b1.tiny $18, b1.small $30,
b1.medium $50, b1.large $100, for a box that runs all the time. A box someone
stopped by hand costs $0, unless it has a run schedule. A box of an unknown size shows "unknown" and is left
out of the total.

**A box with a run schedule also shows "unknown" for now**, even one stopped
by hand, since its schedule may start it again. Its cost would be its share of
the week. The listing now shows the schedule's times (see "Run schedules"
below), but working out that share is left for a later version (ADR 0006).

These are the published prices: an Enterprise workspace pays its own orb
rate. Time a box spends running outside its schedule after
`amp boxes start --for` isn't counted.

### What it changes, and only when asked

With no inputs it only reads. Each action input names its target in full, and
is checked before anything runs:

- `deploy` (`namespace/box/deployment`, with `checkout`): runs
  `amp boxes deploy` in that checkout, then reads the deployed commit back.
  It deploys only to a deployment the box already has, and only commits
  already pushed reach the box. The deploy saves its target in
  `.amp/box-deploy.json` in the checkout.
- `restart` (`namespace/box/deployment`): restarts that deployment's services
  on the box, then shows its last log lines.
- `logs` (`namespace/box/deployment`): shows its last `logLines` log lines.
- `stop` (`namespace/box`): stops that box, then reads its status back.
- `schedule` (`namespace/box`, version 2): sets or clears that box's run
  schedule, **only with `approve: true`** (see below).

### Run schedules

**The listing shows each box's schedule** (version 2026.12.28.1): "none" when
it has none (it runs all the time), or its start and stop times, days and time
zone, such as "08:00-18:00 mon-fri Europe/London". "daily" means every day.
Days are shown in week order, so "fri-mon,wed" shows as "mon,wed,fri-sun".

It reads the schedule in the shape Amp's Box documentation gives for
`amp boxes list` and `show`: `start`, `stop`, `timeZone` and `days`, plus
`nextStart` and `nextStop`, which it doesn't show. No real example of a box
with a schedule has been seen yet, so if amp reports one in any other way, even
one part of it, the listing says "schedule unreadable" rather than guess, never
"none" (ADR 0006). That includes:

- any other key in the schedule, such as `enabled` or `paused`, since it could
  mean the window isn't in use;
- a time zone in another case than Amp's, such as `europe/london`;
- days given as an empty list or empty text. Days left out, or `null`, mean
  every day, as leaving out `--days` does.

To set a schedule, name the box and give the start and stop times and the time
zone, plus the weekdays if not every day:

```sh
swamp behavior run amp-box-model run \
  --input schedule=<namespace>/<box> --input scheduleOn=08:00 \
  --input scheduleOff=18:00 --input scheduleDays=mon-fri \
  --input scheduleTz=Europe/London
```

Only the inputs this extension has are accepted: a mistyped name, such as
`aprove`, is refused rather than ignored (ADR 0006).

Without `--input approve=true`, that only says what it would change ("Would set
...; nothing changed"). Run it again with `approve=true` to change it. To remove
a schedule, use `--input scheduleClear=true` instead of the times.

Each change reads the box before and after, and the result records both, such as
"Set <namespace>/<box>'s schedule to 08:00-18:00 mon-fri Europe/London: before
none; read back 08:00-18:00 mon-fri Europe/London". It says "Set" only when the
read-back shows the same times, days and zone it asked for, or none after a
clear; otherwise it says the change "is not confirmed", with what it read back.
Any schedule input without `schedule`
naming a box is refused, and so is anything unclear: a time that isn't HH:MM,
the same start and stop, a missing time zone, or weekdays that aren't like
`mon-fri`. Only that one box is changed. A schedule stops and starts the box,
which changes its cost.

Log lines are printed to your terminal, on stderr, whether or not you run it
with `--json`. They are never kept in the result, and swamp doesn't store
stderr in its run logs.

### Phrases

- "list my amp boxes with cost": every box, with its cost and the total.
- "which amp boxes are running": the running boxes only.
- "amp box schedules" (version 2): each box with its run schedule, or none;
  "No Amp Boxes found." when there are none. It only reads.

All three need the amp CLI installed and signed in, and the behavior instance
`amp-box-model`. The extension can make changes, so puddlerouter asks before
it runs any of them.

## For the builder

First draft generated by puddleworks-factory from the app spec `amp-box`.
See [CLAUDE.md](CLAUDE.md) for the bounded purpose and what is out of scope.

Spec: Capture request `e9fb104c-b762-4ec5-acd0-8cc9d5c59c49`, version 2, hash `3bb9250aefcd03ab2a7bcf34885658c7121c9cf27c63c36799dca5b7d3f4b337`.
The copies in `spec/requests/e9fb104c-…` have real Box, namespace and
deployment names replaced with placeholders, so they no longer reproduce that
hash; the agreed text is kept in Capture.

Version 2's spec (run schedules, #314): request
`0d35eca4-3f37-4f7e-9a8f-3bb5f92befc1`, version 1, hash
`1f987aa772fbd1c49898b5a903eca284bb8ae3916874948fd58bafb6b9f088a1`, kept in
[spec/requests](spec/requests/0d35eca4-3f37-4f7e-9a8f-3bb5f92befc1/outcome-spec.v1.json)
with its process notes redacted, since they named real Boxes; a test checks the
hash. The decisions for version 2 are in [docs/adr](docs/adr): what version 2
leaves alone (0001), why a schedule change needs `approve` (0002), reading a
schedule (0003, partly replaced by 0006), which environment amp gets (0004), why
it is public with its history kept (0005), and how it now shows a schedule's
times and checks its inputs (0006).

**How amp signs in (Mark's choice (c) for Q314-CRED, ADR 0004).** Four amp
commands run with only `PATH`, `HOME` and the XDG folders: `amp boxes list`,
`amp boxes show`, `amp boxes deployments` and `amp boxes schedule`. So amp uses
its own saved sign-in and no token variable reaches it. That covers the
listing and the schedule change, **and also the reads inside version 1's
actions**: stop and deploy read the box with `show`, and deploy, restart and
logs find the deployment with `deployments`. Only `amp boxes deploy`,
`amp boxes exec` (restart and logs) and `amp boxes stop` themselves keep
version 1's whole environment. This is decided in one function, `ampEnvFor`.

The narrow commands lose `AMP_API_KEY` or any other token variable, `AMP_URL` (so a non-default Amp
server isn't used), proxy settings (`HTTP_PROXY`, `HTTPS_PROXY`, `NO_PROXY`),
CA bundles (`SSL_CERT_FILE`, `NODE_EXTRA_CA_CERTS`), `TMPDIR`, the locale
(`LANG`, `LC_*`), and `XDG_RUNTIME_DIR` and `DBUS_SESSION_BUS_ADDRESS` (so a
Linux keyring sign-in can't be reached). If you sign in to amp only through
`AMP_API_KEY`, or need a proxy or a company CA to reach Amp, the listing,
the schedule change and the first read of deploy, restart, logs and stop
would fail with amp's reason, before anything changes.

The version 2 tests use a fake amp in the test code, built from redacted real
output with placeholder names (`extensions/models/testdata/`). They run with
read permission only, so no test can start the real amp; no real Box was listed,
deployed, stopped or scheduled to build it. `python3 scripts/mutate.py .` is the
mutation check: every mutant must be caught.

- Extension: `@puddleworks/amp-box` in `extensions/models/amp_box.ts`
- Entry point: workflow `@puddleworks/amp-box` in
  `workflows/workflow-amp-box.yaml`
- Delivery method: `packaged_script`

Create the behavior instance the workflow runs:

```bash
swamp behavior create @puddleworks/amp-box amp-box-model
```

Run it:

```bash
swamp workflow run @puddleworks/amp-box
```

Test it:

```bash
DENO=$(swamp doctor extensions --json | jq -r '.denoPath')
$DENO check extensions/models/amp_box.ts
$DENO test --allow-read extensions/models/
```

CI (`.github/workflows/ci.yml`) runs the tests and a publish dry run. The
dry run needs two repository secrets, `SWAMP_API_KEY` and
`SWAMP_SIGNIN_TOKEN`. `SWAMP_API_KEY` can be a scoped API token from
`swamp auth token create --collective <collective> --scopes <scopes>`; see
`swamp auth token create --help` for the scopes. That command creates an API
token only; this README doesn't say where `SWAMP_SIGNIN_TOKEN` comes from.
