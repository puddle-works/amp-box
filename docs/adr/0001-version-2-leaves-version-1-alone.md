# 0001. Version 2 leaves version 1 alone

## Status

Accepted, 23 December 2026.

## Context

Version 2 (Capture request 0d35eca4-3f37-4f7e-9a8f-3bb5f92befc1, #314) adds run
schedules. Its agreed scope leaves out "everything amp-box already does". Open
issue #2 (first deploys to existing Boxes) will change `deploy` and the listing
at the same time, so the two should merge without fighting.

## Decision

- deploy, restart, logs and stop work as in version 1, with the same inputs,
  checks and order, with one change from ADR 0004: their reads, with
  `amp boxes show` and `amp boxes deployments`, now run with only `PATH`, `HOME`
  and the XDG folders, while `deploy`, `exec` and `stop` themselves keep the
  whole environment. A user who signs in only through a token variable, a proxy
  or a company CA would see those actions fail at their first read. Version 2
  adds its inputs to the same `run` method, and its schedule change runs last,
  after version 1's actions.
- The listing keeps its fields. Two things change in it, both because of the
  schedule (ADR 0003): a box with no schedule now says "none" instead of "always
  on", and a box with a schedule shows "schedule unreadable" and an unknown cost
  instead of a cost worked out from a guessed format.
- The new code sits in new functions (`scheduleChange`, `changeSchedule`,
  `scheduleText`, `ampEnvFor`); `act` gains two lines.

## Consequences

Issue #2's change can be rebased onto this with conflicts only where both add
inputs to `RunArgsSchema` and its tests.
