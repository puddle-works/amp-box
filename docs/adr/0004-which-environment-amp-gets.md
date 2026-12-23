# 0004. Which environment amp gets

## Status

Proposed, 23 December 2026. Waiting on Mark's answer to Q314-CRED. Built as
option (c), the manager's recommendation, in the meantime.

## Context

Version 1 runs every amp command with the caller's whole environment, so any
token variable, such as AMP_API_KEY, and git or SSH settings reach it. deploy
may need some of those, since it works with git in the checkout. The spec
assumes "the amp CLI is signed in as the boxes' owner" and "needs no credentials
beyond the signed-in amp CLI". The options were: (a) keep version 1's whole
environment for every call; (b) only PATH, HOME and the XDG folders for every
call; (c) only those for reading and the schedule change, and the whole
environment for deploy, exec (restart and logs) and stop.

## Decision

Option (c). `ampEnvFor` is the one place it is decided: `amp boxes list`,
`show`, `deployments` and `schedule` get only `PATH`, `HOME`, `XDG_CONFIG_HOME`,
`XDG_DATA_HOME`, `XDG_CACHE_HOME` and `XDG_STATE_HOME` (when set), with the rest
cleared; every other call gets the whole environment, as in version 1.

## Consequences

- If Mark chooses (a) or (b), only `ampEnvFor` changes.
- Whether amp's own saved sign-in works with the cleared environment hasn't been
  tried, since no real amp has been run. If it doesn't, listing fails with amp's
  reason and nothing changes.
