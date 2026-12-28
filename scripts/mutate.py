"""Mutation check for @puddleworks/amp-box version 2 (#314), with the
2026.12.28.1 schedule reading and strict inputs (ADR 0006), and the review
Lows #314 L1 to L3 (unknown keys, empty days, zone case, settings builder).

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
    ('S1 schedule read as none', 'extensions/models/amp_box.ts', '  const unreadable = "schedule unreadable";', '  const unreadable = "none";'),
    ('S2 scheduled box costed', 'extensions/models/amp_box.ts', '  if (schedule !== null) return null;\n', ''),
    ('S3 missing field read as none', 'extensions/models/amp_box.ts', '  if (schedule === null) return "none";', '  if (schedule === null || schedule === undefined) return "none";'),
    ('R1 zone unchecked', 'extensions/models/amp_box.ts', '  if (!start || !stop || zone === null || !ZONE.test(zone) || !days) {', '  if (!start || !stop || zone === null || !days) {'),
    ('R2 stop unchecked', 'extensions/models/amp_box.ts', '  const stop = TIME.exec(str(s.stop) ?? "");', '  const stop = TIME.exec(str(s.stop) ?? "") ?? start;'),
    ('R3 bad days read as daily', 'extensions/models/amp_box.ts', '  const days = readDays(s.days);', '  const days = readDays(s.days) ?? [];'),
    ('R4 any seconds', 'extensions/models/amp_box.ts', 'const TIME = /^([01]\\d|2[0-3]):([0-5]\\d)(?::00)?$/;', 'const TIME = /^([01]\\d|2[0-3]):([0-5]\\d)(?::\\d\\d)?$/;'),
    ('R5 time unanchored', 'extensions/models/amp_box.ts', 'const TIME = /^([01]\\d|2[0-3]):([0-5]\\d)(?::00)?$/;', 'const TIME = /([01]\\d|2[0-3]):([0-5]\\d)(?::00)?/;'),
    ('R6 list items unchecked', 'extensions/models/amp_box.ts', '  if (!Array.isArray(days) || !days.every((d) => typeof d === "string")) {', '  if (!Array.isArray(days)) {'),
    ('R7 missing field crashes', 'extensions/models/amp_box.ts', '  if (typeof schedule !== "object") return unreadable;', ''),
    ('R8 range no wrap', 'extensions/models/amp_box.ts', '    for (let d = a;; d = (d + 1) % 7) {', '    for (let d = a; d <= b || d === a; d = d + 1) {'),
    ('R9 seven days not daily', 'extensions/models/amp_box.ts', '  if (days.length === 0 || days.length === 7) return "daily";', '  if (days.length === 0) return "daily";'),
    ('R10 days unsorted', 'extensions/models/amp_box.ts', '  return [...set].sort((x, y) => x - y);', '  return [...set];'),
    ('R11 pairs as ranges', 'extensions/models/amp_box.ts', '    if (j - i >= 2) parts.push(', '    if (j - i >= 1) parts.push('),
    ('R12 days upper-case refused', 'extensions/models/amp_box.ts', '  const text = days.toLowerCase();', '  const text = days;'),
    ('R13 request text not canonical', 'extensions/models/amp_box.ts', '      daysText(expandDays(days || "mon-sun")!)', '      days || "daily"'),
    ('G1 strict dropped', 'extensions/models/amp_box.ts', '  return z.strictObject({ ...settings.partial().shape, ...inputs });', '  return z.object({ ...settings.partial().shape, ...inputs });'),
    ('G2 settings not spread (review X1)', 'extensions/models/amp_box.ts', '  return z.strictObject({ ...settings.partial().shape, ...inputs });', '  return z.strictObject({ ...inputs });'),
    ('G3 settings required', 'extensions/models/amp_box.ts', '  return z.strictObject({ ...settings.partial().shape, ...inputs });', '  return z.strictObject({ ...settings.shape, ...inputs });'),
    ('G4 settings any type', 'extensions/models/amp_box.ts', '  return z.strictObject({ ...settings.partial().shape, ...inputs });', '  return z.strictObject({ ...(Object.fromEntries(Object.keys(settings.shape).map((k) => [k, z.unknown().optional()])) as Record<never, never>), ...inputs });'),
    ('K1 unknown keys ignored (L1)', 'extensions/models/amp_box.ts', '  if (Object.keys(s).some((k) => !SCHEDULE_KEYS.includes(k))) {', '  if (false) {'),
    ('K2 enabled allowed (L1)', 'extensions/models/amp_box.ts', '  "nextStop",\n];', '  "nextStop",\n  "enabled",\n  "paused",\n];'),
    ('K3 empty days list daily (L2, review X2)', 'extensions/models/amp_box.ts', '  return days.length ? expandDays(days.join(",")) : null;', '  return days.length ? expandDays(days.join(",")) : [];'),
    ('K4 empty days text daily (L2, review X3)', 'extensions/models/amp_box.ts', '  if (days === "") return null;', '  if (days === "") return [];'),
    ('K5 zone any case (L3, review X4)', 'extensions/models/amp_box.ts', 'const ZONE = /^(?:UTC|[A-Z][A-Za-z_]+(?:\\/[A-Z][A-Za-z0-9_+-]*){1,2})$/;', 'const ZONE = /^(?:UTC|[A-Z][A-Za-z_]+(?:\\/[A-Z][A-Za-z0-9_+-]*){1,2})$/i;'),
    ('K6 24:00 allowed (review X5)', 'extensions/models/amp_box.ts', 'const TIME = /^([01]\\d|2[0-3]):([0-5]\\d)(?::00)?$/;', 'const TIME = /^([01]\\d|2[0-4]):([0-5]\\d)(?::00)?$/;'),
    ('K7 missing days unreadable', 'extensions/models/amp_box.ts', '  if (days === null || days === undefined) return [];', '  if (days === null) return [];'),
    ('V1 model version not bumped', 'extensions/models/amp_box.ts', '  version: "2026.12.28.1",', '  version: "2026.12.24.3",'),
    ('V2 manifest not bumped', 'manifest.yaml', 'version: "2026.12.28.1"', 'version: "2026.12.24.3"'),
    ('V3 upgrade entry dropped', 'extensions/models/amp_box.ts', '      toVersion: "2026.12.28.1",', '      toVersion: "2026.12.24.3",'),
    ('E1 schedule gets whole env', 'extensions/models/amp_box.ts', '    ["list", "show", "deployments", "schedule"].includes(args[1]);', '    ["list", "show", "deployments"].includes(args[1]);'),
    ('E2 deploy narrowed', 'extensions/models/amp_box.ts', '  const narrow = args[0] === "boxes" &&', '  const narrow = args[0] === "boxes" || args[1] === "deploy" ||'),
    ('E3 env copies all', 'extensions/models/amp_box.ts', '  for (const k of NARROW_ENV) if (from[k] !== undefined) env[k] = from[k];', '  for (const k of Object.keys(from)) env[k] = from[k];'),
    ('E4 no XDG', 'extensions/models/amp_box.ts', '  "XDG_CONFIG_HOME",\n', ''),
    ('O1 clearEnv dropped', 'extensions/models/amp_box.ts', '...(env ? { clearEnv: true, env } : {}),', '...(env ? { env } : {}),'),
    ('O3 read-back from request', 'extensions/models/amp_box.ts', '    after = await scheduleOf(amp, c.box);', '    after = c.text;'),
    ('O7 clear skips approve', 'extensions/models/amp_box.ts', '  if (!approve) {', '  if (!approve && c.text !== "none") {'),
    ('F1 always confirmed', 'extensions/models/amp_box.ts', '  const confirmed = after === c.text;', '  const confirmed = true;'),
    ('F2 any schedule confirms a set', 'extensions/models/amp_box.ts', '  const confirmed = after === c.text;', '  const confirmed = c.text === "none" ? after === "none" : after !== "none";'),
    ('F5 read-back failure silent', 'extensions/models/amp_box.ts', '    actions.push(\n      `Ran amp boxes schedule for ${c.box} (${c.text}); amp said it was done', '    actions.concat(\n      `Ran amp boxes schedule for ${c.box} (${c.text}); amp said it was done'),
    ('N1 realAmp builds its own options', 'extensions/models/amp_box.ts', '    ampCommandOptions(args, opts, ampEnvSource.read()),', '    { args, cwd: opts?.cwd, stdout: "piped", stderr: "piped" },'),
    ('N4 confirmed when changed', 'extensions/models/amp_box.ts', '  const confirmed = after === c.text;', '  const confirmed = before !== after;'),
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
