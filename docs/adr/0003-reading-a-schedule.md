# 0003. Reading a schedule waits for a real example

## Status

Accepted, 23 December 2026, on the coordinator's instruction with the samples.
Partly replaced on 28 December 2026 by ADR 0006, which reads a schedule in the
shape Amp's documentation gives and confirms a change by its read-back. The
cost decision below still stands.

## Context

The custodian captured redacted output of `amp boxes list`, `show` and
`deployments`. `schedule` is a field of every box, and it was `null` on every
one: no sample shows a box with a schedule, and none was created to get one.
Version 1 guessed the format (`start` or `on`, `stop` or `off`, `days`, and
`timeZone`, `time_zone` or `tz`); nothing showed that guess was right. A
deployment has no schedule; it is per box.

## Decision

- `scheduleText` shows `null` as "none", and anything else, including a missing
  field, as "schedule unreadable". It never shows a guessed time.
- A box with a schedule has an unknown projected cost, left out of the total,
  even when it was stopped by hand, since its schedule may start it again;
  version 1's share-of-the-week cost is removed with the guess.
- After `amp boxes schedule` exits 0, the result says "Set" only when the
  read-back agrees: "none" after a clear, anything but "none" after a set.
  Otherwise it says the change "is not confirmed", with what was read back. If
  the read-back itself fails, the error says amp reported the change done.
- After a change, the read-back shows "none" after a clear, and "schedule
  unreadable" after a set: that confirms a schedule is now there, but not its
  times.

## Consequences

AC2's read-back can't show the times yet. When a real sample of a box with a
schedule arrives, `scheduleText` and `projectedCost` learn its shape, with
tests, and the share-of-the-week cost comes back.
