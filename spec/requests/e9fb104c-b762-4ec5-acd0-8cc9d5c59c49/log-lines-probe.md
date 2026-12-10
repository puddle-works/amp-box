# Where amp-box's log lines go

AC5 shows a deployment's last log lines; the agreed constraint is that log
lines are shown but never stored. amp-box writes them to stderr (`toStderr` in
`extensions/models/amp_box.ts`), never to the method's logger, the result or
`actions`. This records the check that chose stderr.

## The probe

On 2026-12-09, with swamp 20261209.004622.0, in a fresh `swamp repo init`
repo, a probe model's method wrote one line through `context.logger.info`
(`LOGGER-LINE-XYZ`) and one to `Deno.stderr` (`STDERR-LINE-XYZ`). A workflow
ran it with `swamp workflow run`, plain and with `--json`, then every file
under `.swamp/` (except the extension bundle, which holds the source) was
searched for both lines.

| Where                       | Logger line | Stderr line |
| --------------------------- | ----------- | ----------- |
| Terminal, plain run         | shown       | shown       |
| Terminal, `--json` run      | not shown   | shown       |
| `.swamp/workflow-runs/*.log` | stored      | not stored  |
| `.swamp/outputs/` (`behavior run`) | stored | not stored |

So the logger would store the lines and hide them under `--json`; stderr shows
them in both modes and stores them nowhere. The tests inject the `show`
function, so they check that the lines reach it and stay out of the result and
`actions`; this probe is the check of the real stderr path.
