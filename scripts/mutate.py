"""Mutation check for @puddleworks/amp-box version 2 (#314).

Run from the repository root:  python3 scripts/mutate.py .
Each mutation weakens one rule, runs the tests (read permission only, so no
real amp can run), and puts the file back. "caught" means a test failed;
"SURVIVED" means no test noticed. The file is restored even when a run
fails. The runner is copied from @puddleworks/swamp-release's.
"""
import os, pathlib, re, signal, subprocess, sys
root = pathlib.Path(sys.argv[1])
M = [
    ('A1 no approve needed', 'extensions/models/amp_box.ts', '  if (!approve) {\n    actions.push(', '  if (false) {\n    actions.push('),
    ('A2 approve ignored', 'extensions/models/amp_box.ts', '    if (schedule) await changeSchedule(amp, schedule, args.approve, actions);', '    if (schedule) await changeSchedule(amp, schedule, true, actions);'),
    ('A3 no box needed', 'extensions/models/amp_box.ts', '    if (given) {\n      throw', '    if (given && false) {\n      throw'),
    ('A4 any box', 'extensions/models/amp_box.ts', '  if (!BOX.test(args.schedule)) {\n    throw new Error("schedule must be a box as namespace/box");', '  if (false) {\n    throw new Error("schedule must be a box as namespace/box");'),
    ('A5 clear with times', 'extensions/models/amp_box.ts', '      throw new Error("scheduleClear can\'t be given with a new schedule");', '      // allowed'),
    ('A6 times unchecked', 'extensions/models/amp_box.ts', '  if (!HHMM.test(args.scheduleOn) || !HHMM.test(args.scheduleOff)) {', '  if (!args.scheduleOn) {'),
    ('A7 same times', 'extensions/models/amp_box.ts', '  if (args.scheduleOn === args.scheduleOff) {', '  if (false) {'),
    ('A8 any zone', 'extensions/models/amp_box.ts', '  if (!ZONE.test(args.scheduleTz)) {', '  if (!args.scheduleTz) {'),
    ('A9 any days', 'extensions/models/amp_box.ts', '  if (days && !DAYS.test(days)) {', '  if (false) {'),
    ('A10 days dropped', 'extensions/models/amp_box.ts', '      ...(days ? ["--days", days] : []),', ''),
    ('A11 days lower-case lost', 'extensions/models/amp_box.ts', '  const days = args.scheduleDays.toLowerCase();', '  const days = args.scheduleDays;'),
    ('A12 no read-back', 'extensions/models/amp_box.ts', '    after = await scheduleOf(amp, c.box);', '    after = before;'),
    ('A13 no before', 'extensions/models/amp_box.ts', '  const before = await scheduleOf(amp, c.box);', '  const before = "none";'),
    ('A14 zone unanchored', 'extensions/models/amp_box.ts', 'const ZONE = /^(?:UTC|[A-Z][A-Za-z_]+(?:\\/[A-Z][A-Za-z0-9_+-]*){1,2})$/;', 'const ZONE = /(?:UTC|[A-Z][A-Za-z_]+(?:\\/[A-Z][A-Za-z0-9_+-]*){1,2})/;'),
    ('A15 days unanchored', 'extensions/models/amp_box.ts', 'const DAYS = new RegExp(`^${DAY}(?:-${DAY})?(?:,${DAY}(?:-${DAY})?)*$`);', 'const DAYS = new RegExp(`${DAY}(?:-${DAY})?(?:,${DAY}(?:-${DAY})?)*`);'),
    ('S1 schedule read as none', 'extensions/models/amp_box.ts', '  return schedule === null ? "none" : "schedule unreadable";', '  return "none";'),
    ('S2 scheduled box costed', 'extensions/models/amp_box.ts', '  if (schedule !== null) return null;\n', ''),
    ('S3 missing field read as none', 'extensions/models/amp_box.ts', '  return schedule === null ? "none" : "schedule unreadable";', '  return schedule === null || schedule === undefined ? "none" : "schedule unreadable";'),
    ('E1 schedule gets whole env', 'extensions/models/amp_box.ts', '    ["list", "show", "deployments", "schedule"].includes(args[1]);', '    ["list", "show", "deployments"].includes(args[1]);'),
    ('E2 deploy narrowed', 'extensions/models/amp_box.ts', '  const narrow = args[0] === "boxes" &&', '  const narrow = args[0] === "boxes" || args[1] === "deploy" ||'),
    ('E3 env copies all', 'extensions/models/amp_box.ts', '  for (const k of NARROW_ENV) if (from[k] !== undefined) env[k] = from[k];', '  for (const k of Object.keys(from)) env[k] = from[k];'),
    ('E4 no XDG', 'extensions/models/amp_box.ts', '  "XDG_CONFIG_HOME",\n', ''),
    ('O1 clearEnv dropped', 'extensions/models/amp_box.ts', '...(env ? { clearEnv: true, env } : {}),', '...(env ? { env } : {}),'),
    ('O3 read-back from request', 'extensions/models/amp_box.ts', '    after = await scheduleOf(amp, c.box);', '    after = c.text === "none" ? "none" : "schedule unreadable";'),
    ('O7 clear skips approve', 'extensions/models/amp_box.ts', '  if (!approve) {', '  if (!approve && c.text !== "none") {'),
    ('F1 always confirmed', 'extensions/models/amp_box.ts', '  const confirmed = c.text === "none" ? after === "none" : after !== "none";', '  const confirmed = true;'),
    ('F5 read-back failure silent', 'extensions/models/amp_box.ts', '    actions.push(\n      `Ran amp boxes schedule for ${c.box} (${c.text}); amp said it was done', '    actions.concat(\n      `Ran amp boxes schedule for ${c.box} (${c.text}); amp said it was done'),
    ('N1 realAmp builds its own options', 'extensions/models/amp_box.ts', '    ampCommandOptions(args, opts, ampEnvSource.read()),', '    { args, cwd: opts?.cwd, stdout: "piped", stderr: "piped" },'),
    ('N4 confirmed when changed', 'extensions/models/amp_box.ts', '  const confirmed = c.text === "none" ? after === "none" : after !== "none";', '  const confirmed = before !== after;'),
    ('H1 result stored as latest', 'extensions/models/amp_box.ts', 'context.writeResource("result", "result", result)', 'context.writeResource("result", "latest", result)'),
    ('H1b result stored as LATEST', 'extensions/models/amp_box.ts', 'context.writeResource("result", "result", result)', 'context.writeResource("result", "LATEST", result)'),
    ('H2 non-JSON list read as empty', 'extensions/models/amp_box.ts', '    throw new Error(`amp ${args.slice(0, 2).join(" ")} did not print JSON`);', '    return [];'),
]
# Only what deno needs: never a key or token from the caller (N3). NO_COLOR
# keeps " ... FAILED" readable, and colour codes are stripped anyway (N4).
env = {k: os.environ[k] for k in ("PATH", "HOME", "DENO_DIR") if k in os.environ}
env["NO_COLOR"] = "1"
ANSI = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")
# A stop (SIGTERM, Ctrl-C) unwinds through `finally`, so the file is put back.
signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))
for name, f, old, new in M:
    p = root / f; orig = p.read_text()
    if orig.count(old) != 1:
        print(f"{name}: PATTERN NOT FOUND ({orig.count(old)})", flush=True); continue
    p.write_text(orig.replace(old, new, 1))
    try:
        r = subprocess.run(["deno","test","--allow-read","extensions/models/"], cwd=root, capture_output=True, text=True, env=env, timeout=600)
        out = ANSI.sub("", r.stdout + r.stderr)
        failed = [l.split(" ... ")[0] for l in out.splitlines() if " ... FAILED" in l]
        # A mutant that doesn't compile proves nothing about the tests.
        verdict = "caught" if failed else ("BROKE (no test ran)" if r.returncode != 0 else "SURVIVED")
        print(f"{name}: {verdict} {failed[:3]}", flush=True)
    finally:
        p.write_text(orig)
