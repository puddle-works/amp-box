# 0002. A schedule change needs approve

## Status

Accepted, 23 December 2026, on the coordinator's ruling Q314-APPROVE: the
approve gate covers only the new schedule set and clear.

## Context

The spec says it "changes nothing unless a run names a box and a schedule
change" (AC4). The coordinator's rule for this campaign is that every new write
sits behind an explicit approve flag that is off by default. Version 1's deploy,
restart and stop have no such flag, and changing them is out of scope (ADR
0001).

## Decision

- A schedule change needs `schedule` naming one box as `namespace/box`, and
  `approve: true`. Without approve, the run reads the box and adds a line saying
  what it would change and that nothing changed.
- Every schedule input is checked before any amp call: any of them without
  `schedule` is refused, as are a time that isn't HH:MM, equal start and stop
  times, a missing or odd time zone, weekdays not like `mon-fri` or `sat,sun`,
  and `scheduleClear` together with times.
- The change runs `amp boxes schedule <namespace/box>` with only `--on`,
  `--off`, `--days` (when given) and `--tz`, or only `--clear`, and reads the
  box back with `amp boxes show` before and after. The result's action line
  records both.

## Consequences

The "amp box schedules" recipe runs `run` with no inputs, so it only reads.
Version 1's write inputs still act without approve, as before.
