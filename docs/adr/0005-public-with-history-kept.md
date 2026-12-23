# 0005. Public, with its history kept

## Status

Accepted, 23 December 2026: Mark chose to publish publicly (Q314-VIS, Y97) and
to leave the git history as it is (Q314-HIST, Y99).

## Context

The manifest said `visibility: private` only because the factory template starts
that way; nobody had chosen it (review F9). Version 2 also replaced real Box,
namespace and deployment names with placeholders in every tracked file (review
F6 and G1), in ordinary commits. The commits before that, from version 1 and the
first version 2 build, still hold those names. Removing them from history would
mean rewriting the branch and force-pushing it.

## Decision

- `manifest.yaml` and the CI publish job both say `visibility: public`, so
  anyone can find and pull `@puddleworks/amp-box` from the swamp registry. CI
  checks the two match.
- The history stays as it is: no rewrite and no force-push.

## Consequences

- The published package is built from the current files only, which hold
  placeholders, so it carries none of the real names.
- The git repository's history still holds them in the commits before the
  placeholder change. Anyone who can read the repository can see them there.
- A later rewrite would need Mark's approval, since it loses history and needs a
  force-push.
