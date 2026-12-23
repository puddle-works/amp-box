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

Option (c), decided by the command amp is given. `ampEnvFor` is the one place it
is decided: `amp boxes list`, `amp boxes show`, `amp boxes deployments` and
`amp boxes schedule` get only `PATH`, `HOME`, `XDG_CONFIG_HOME`,
`XDG_DATA_HOME`, `XDG_CACHE_HOME` and `XDG_STATE_HOME` (when set), with the rest
cleared. `amp boxes deploy`, `amp boxes exec` and `amp boxes stop` get the whole
environment, as in version 1.

Because it goes by command, the reads inside version 1's actions are narrow too:
stop and deploy check the box with `show`, before and after; deploy, restart and
logs find the deployment with `deployments`. Only the changing command itself
keeps the whole environment.

## Consequences

- If Mark chooses (a) or (b), only `ampEnvFor` changes.
- The narrow commands lose `AMP_API_KEY` or any other token variable, `AMP_URL`
  (so a non-default Amp server isn't used), proxy settings (`HTTP_PROXY`,
  `HTTPS_PROXY`, `NO_PROXY`), CA bundles (`SSL_CERT_FILE`,
  `NODE_EXTRA_CA_CERTS`), `TMPDIR`, the locale (`LANG`, `LC_*`), and
  `XDG_RUNTIME_DIR` and `DBUS_SESSION_BUS_ADDRESS` (so a Linux keyring sign-in
  can't be reached).
- Whether amp's own saved sign-in works with the cleared environment hasn't been
  tried, since no real amp has been run. If it doesn't, the listing, the
  schedule change and the first read of deploy, restart, logs and stop fail with
  amp's reason, before anything changes. A user signed in only through
  `AMP_API_KEY`, or reaching Amp through a proxy or a company CA, is in that
  case.
- A user with `AMP_URL` set could, in principle, have the narrow reads go to the
  default Amp server while deploy and stop go to theirs. This package never sets
  it.
