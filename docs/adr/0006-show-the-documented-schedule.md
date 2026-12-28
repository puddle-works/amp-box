# 0006. Show the schedule in the shape Amp documents, and refuse unknown inputs

## Status

Accepted, 28 December 2026, for version 2026.12.28.1, on the coordinator's
instruction for the #314 fix (Y1004, puddle-works/amp-box issue 3). It replaces
the parts of ADR 0003 about showing a schedule and confirming a change.
Amended the same day, before any publish, for the separate review's Lows
#314 L1 to L4 (Y1028 a): unknown keys and empty days are unreadable, and the
settings are checked. Amended again for CI (Y1028 a-2): the run arguments are a
literal schema, without the settings helper.

## Context

The #314 spec (request 0d35eca4, version 1) asks for each box's run schedule:
"The listing shows each box's schedule, or none" (AC1), a set that "the
read-back shows" (AC2), and "amp box schedules" answering "each box's
schedule" (AC5), with "start and stop times, days and time zone" in the
desired outcome. Version 2026.12.24.3 showed every schedule as "schedule
unreadable", because ADR 0003 waited for a real example and none has come:
every captured box has `schedule: null`. So the ACs were not met.

Amp's own Box documentation (the deploying-boxes skill) says `amp boxes show`
and `amp boxes list` return `schedule` with `start`, `stop`, `timeZone`,
`days`, `nextStart` and `nextStop`. It names the fields, but not how each
value is written. `amp boxes schedule` takes `--on`/`--off` as 24-hour HH:MM
times, `--tz` as an IANA zone and `--days` as weekdays such as `mon-fri`.

Separately, swamp hands a method the model's settings with its inputs (the
#146 BL-69 class). This model has no settings, and its run arguments were a
plain object that silently dropped any key it didn't know.

## Decision

- `scheduleText` reads the documented fields. `start` and `stop` must be
  HH:MM (HH:MM:00 is accepted, its seconds dropped), `timeZone` an IANA zone
  or UTC in Amp's case, and `days` either missing or null (every day, as
  leaving out `--days` is), the same weekday text `--days` takes, or a list of
  weekday names. An empty list or empty text is unreadable: nothing says it
  means every day (#314 L2). Every day shows as "daily". It shows them
  as "08:00-18:00 mon-fri Europe/London", days in week order, runs of three or
  more as a range. `nextStart` and `nextStop` are not shown.
- If any part isn't in that form, or the schedule has any key besides the
  six documented ones (such as `enabled: false`, which could mean the window
  isn't in use), the whole schedule is "schedule unreadable", never "none"
  and never a guessed time (#314 L1). A missing `schedule` field is still
  unreadable.
- A change is confirmed only when the read-back text equals what was asked
  for, written the same way: "none" after a clear, the same times, days and
  zone after a set. A read-back with other days, or one it can't read, is
  "not confirmed", with what was read back.
- A scheduled box's projected cost stays "unknown" and out of the total, as
  in ADR 0003. Working out its share of the week, with daylight saving and
  overnight windows, is not part of this fix.
- `RunArgsSchema` is strict: an unknown key is refused. It is a literal
  `z.strictObject({ ... })` with every input written out, with no spread and
  no helper call, because swamp's push reads a method's arguments from the
  source text. swamp 20261228.034846.0 warns `partial-method-listing` and
  lists no arguments for a schema built by a call, which failed CI's publish
  dry run (Y1028 a-2); an earlier `argsWithSettings` helper is removed. There
  are no settings today. A setting added later must be written out in
  `RunArgsSchema` too, with its own type and optional, since swamp hands a
  method the settings with its inputs: a test checks that each setting is
  there in the source and optional (#314 L3). The method still reads settings
  from `globalArgs`.
- Version 2026.12.28.1, with an upgrade entry that keeps the settings as they
  are.

## Consequences

The listing, the recipes and a change's read-back now show the schedule's
times, days and zone. The value formats are inferred from the documented field
names and the `amp boxes schedule` options, not from a captured sample, so the
first real run on a scheduled box is the proof. If amp writes any value
another way, the listing says "schedule unreadable" and a set says "not
confirmed" rather than claiming success, and this reader needs a test and a
fix from that sample.

A run with a mistyped input, such as `aprove`, now fails instead of running
without it. Adding a setting later needs no change here, but its type is
checked in both places.
