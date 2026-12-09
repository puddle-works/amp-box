# Change plan: amp-box, spec version 1 to 2

Request: http://127.0.0.1:3002/requests/e9fb104c-b762-4ec5-acd0-8cc9d5c59c49

Why it changed: The running-only phrase answered 'You have no Amp Boxes.' when boxes exist but none run; one empty answer true for both phrases replaces it, since Capture allows only one whenEmpty.

## What changed

- acceptanceCriteria, changed: AC3: When there are no boxes to show (none at all, or none running when asked which are running), the answer is "No Amp boxes available" (was: AC3: When there are no boxes, the answer is "You have no Amp Boxes.")

## What it affects

- acceptanceCriteria: Write a test (or a manual check) for each added or changed criterion first, and drop the tests of a removed one. The acceptance map beside this request's outcome spec (acceptance.json) is rewritten in review.

## Every revision

- Agree with the user any change to inputs, settings, output or delivery in spec/app-spec.json; do not guess.
- Update the app's section of CLAUDE.md (purpose, inputs, settings, out of scope) and the README to match.
- Keep amp-box.app-definition.json, at the repo's root, in step with the app's settings: it lists each one and whether it is secret, ships in the package (the manifest's additionalFiles), and readiness checks it against the type. An app built before app definitions has none: write it as docs/contracts/app-definition.md in the Factory says, and list it in additionalFiles.
- Bump the manifest's version.
- Change the finished code only where this plan says; keep everything else as it is.
