/**
 * @puddleworks/amp-box — Amp Box management and cost
 *
 * Report my Amp Boxes with their status, deployments, deployed commit and projected 30-day cost, and, only when an input names a box or deployment, deploy to it, restart its services or stop it, then read the result back.
 *
 * Output: Each Amp Box with its status (running or stopped), size, schedule, deployments with their deployed commit, and projected 30-day cost worked out from its size, schedule and running state (a stopped box costs $0), and the total; "No Amp boxes available" when there are none. When an action input is given, also what that action did and the box or deployment status read back. Log lines are shown in the run log only and never stored.
 *
 * Version 2 (Capture request 0d35eca4-3f37-4f7e-9a8f-3bb5f92befc1, #314) adds
 * each box's run schedule to the listing and, only for a box a run names and
 * only with `approve: true`, sets or clears it and reads it back (ADR 0002).
 *
 * Out of scope:
 * - Creating, deleting or resizing boxes
 * - Custom domains
 * - Managing deployment secrets
 * - Bulk-archiving Amp threads (#121)
 *
 * Built by puddleworks-factory from the app spec `amp-box`. `run` lists the
 * boxes through the amp CLI and `act` does what the action inputs ask, each
 * only for a target it has checked first.
 *
 * @module
 */
import { z } from "npm:zod@4";

/** Settings fixed once per model instance by the builder, not the person running it. */
export const GlobalArgsSchema = z.object({});
/** The settings, as the run method receives them. */
export type GlobalArgs = z.infer<typeof GlobalArgsSchema>;

/**
 * A method's arguments: its inputs, plus each setting, since swamp hands a
 * method the settings with its inputs. Each setting keeps its own type and is
 * optional; the method still reads settings from `globalArgs`. Any other key
 * is refused (ADR 0006).
 */
export function argsWithSettings<
  S extends z.ZodRawShape,
  I extends z.ZodRawShape,
>(settings: z.ZodObject<S>, inputs: I) {
  return z.strictObject({ ...settings.partial().shape, ...inputs });
}

/** Arguments for `run` — one per specification input, with the settings. */
export const RunArgsSchema = argsWithSettings(GlobalArgsSchema, {
  runningOnly: z.boolean().default(false).describe(
    "List only boxes that are running.",
  ),
  logs: z.string().default("").describe(
    "A deployment as namespace/box/deployment whose last service log lines to show; empty for none.",
  ),
  logLines: z.number().int().default(15).describe(
    "How many log lines to show for logs or after a restart.",
  ),
  restart: z.string().default("").describe(
    "A deployment as namespace/box/deployment whose services to restart, then show its last log lines; empty for none.",
  ),
  stop: z.string().default("").describe(
    "A box as namespace/box to stop, then read its status back; empty for none.",
  ),
  deploy: z.string().default("").describe(
    "A deployment as namespace/box/deployment to deploy the current commit of checkout to; empty for none.",
  ),
  checkout: z.string().default("").describe(
    "Absolute path of the git checkout to deploy from; a deploy without it is refused.",
  ),
  schedule: z.string().default("").describe(
    "A box as namespace/box whose run schedule to set or clear, then read back; empty for none.",
  ),
  scheduleOn: z.string().default("").describe(
    "With schedule: the local time the box starts each day, as HH:MM.",
  ),
  scheduleOff: z.string().default("").describe(
    "With schedule: the local time the box stops each day, as HH:MM; earlier than scheduleOn runs overnight.",
  ),
  scheduleDays: z.string().default("").describe(
    "With schedule: the weekdays the window starts on, such as mon-fri or sat,sun; empty for every day.",
  ),
  scheduleTz: z.string().default("").describe(
    "With schedule: the IANA time zone of scheduleOn and scheduleOff, such as Europe/London.",
  ),
  scheduleClear: z.boolean().default(false).describe(
    "With schedule: remove its schedule, so it runs all the time.",
  ),
  approve: z.boolean().default(false).describe(
    "Make the schedule change named by schedule. Without it, the run only says what it would change.",
  ),
});
/** The inputs of one run. */
export type RunArgs = z.infer<typeof RunArgsSchema>;

/** One deployment on a box, as the result keeps it. */
export const DeploymentSchema = z.object({
  name: z.string(),
  status: z.string(),
  commit: z.string(),
});

/** One Amp Box, as the result keeps it: nothing else from the CLI is stored. */
export const BoxSchema = z.object({
  box: z.string(),
  status: z.enum(["running", "stopped"]),
  stoppedReason: z.string().nullable(),
  size: z.string(),
  schedule: z.string(),
  deployments: z.array(DeploymentSchema),
  deploymentsText: z.string(),
  projectedUsd: z.number().nullable(),
  projectedText: z.string(),
});
/** One Amp Box in the result. */
export type Box = z.infer<typeof BoxSchema>;

/**
 * One run's result. Each Amp Box with its status (running or stopped), size, schedule, deployments with their deployed commit, and projected 30-day cost worked out from its size, schedule and running state (a stopped box costs $0), and the total; "No Amp boxes available" when there are none. When an action input is given, also what that action did and the box or deployment status read back. Log lines are shown in the run log only and never stored.
 */
export const ResultSchema = z.object({
  args: RunArgsSchema,
  items: z.array(BoxSchema),
  totalUsd: z.number(),
  totalText: z.string(),
  actions: z.array(z.string()),
  ranAt: z.iso.datetime(),
});
/** One run's result, as written to the result resource. */
export type Result = z.infer<typeof ResultSchema>;

/** What one `amp` CLI call returned. */
export interface AmpResult {
  code: number;
  stdout: string;
  stderr: string;
}
/** Runs `amp <args>` as an argv array, never a shell line. Tests pass a fake. */
export type Amp = (
  args: string[],
  opts?: { cwd?: string },
) => Promise<AmpResult>;

/** The variables a narrow amp call gets, when they are set. */
export const NARROW_ENV = [
  "PATH",
  "HOME",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "XDG_CACHE_HOME",
  "XDG_STATE_HOME",
] as const;

/**
 * The environment one amp call runs with: the one place this is decided
 * (ADR 0004, Proposed on Q314-CRED). Reading (`list`, `show`,
 * `deployments`) and the schedule change get only PATH, HOME and the XDG
 * folders, so amp signs in from its own saved sign-in and no token variable
 * reaches it. deploy, exec (restart and logs) and stop keep version 1's
 * whole environment. Null means the whole environment.
 */
export function ampEnvFor(
  args: string[],
  from: Record<string, string> = Deno.env.toObject(),
): Record<string, string> | null {
  const narrow = args[0] === "boxes" &&
    ["list", "show", "deployments", "schedule"].includes(args[1]);
  if (!narrow) return null;
  const env: Record<string, string> = {};
  for (const k of NARROW_ENV) if (from[k] !== undefined) env[k] = from[k];
  return env;
}

/** The options the real amp runs with for these arguments (ADR 0004). */
export function ampCommandOptions(
  args: string[],
  opts?: { cwd?: string },
  from?: Record<string, string>,
): Deno.CommandOptions {
  const env = ampEnvFor(args, from);
  return {
    args,
    cwd: opts?.cwd,
    ...(env ? { clearEnv: true, env } : {}),
    stdout: "piped",
    stderr: "piped",
  };
}

/** Where the real amp's environment is read from; tests replace it. */
export const ampEnvSource = {
  read: (): Record<string, string> => Deno.env.toObject(),
};

/** The real `amp` CLI, signed in as whoever runs swamp. */
export const realAmp: Amp = async (args, opts) => {
  // swamp-quality-ignore deno-command: driving the amp CLI is the purpose of this extension; arguments are passed as an array, never through a shell
  const out = await new Deno.Command(
    "amp",
    ampCommandOptions(args, opts, ampEnvSource.read()),
  ).output();
  const text = new TextDecoder();
  return {
    code: out.code,
    stdout: text.decode(out.stdout),
    stderr: text.decode(out.stderr),
  };
};

/**
 * Shows text to the person running it without storing it: swamp keeps what a
 * method logs, but not what it writes to stderr.
 */
export type Show = (text: string) => void;
const toStderr: Show = (text) => {
  Deno.stderr.writeSync(
    new TextEncoder().encode(text.endsWith("\n") ? text : `${text}\n`),
  );
};

/**
 * US dollars for 30 days of running, by size: Amp's published prices, which
 * `manage_amp boxes prices` gave for both of Mark's owners.
 */
export const PRICE_PER_30_DAYS: Record<string, number> = {
  "b1.tiny": 18,
  "b1.small": 30,
  "b1.medium": 50,
  "b1.large": 100,
};

/** A name part: starts with a letter or digit, so the CLI never reads it as an option. */
const PART = "[A-Za-z0-9][A-Za-z0-9._-]*";
const BOX = new RegExp(`^${PART}/${PART}$`);
const DEPLOYMENT = new RegExp(`^(${PART}/${PART})/(${PART})$`);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

async function call(amp: Amp, args: string[], cwd?: string): Promise<string> {
  const out = await amp(args, cwd ? { cwd } : undefined);
  if (out.code !== 0) {
    const why = out.stderr.trim().split("\n")[0] || `exit code ${out.code}`;
    throw new Error(`amp ${args.slice(0, 2).join(" ")} failed: ${why}`);
  }
  return out.stdout;
}

async function callJson(amp: Amp, args: string[]): Promise<unknown> {
  const text = await call(amp, args);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`amp ${args.slice(0, 2).join(" ")} did not print JSON`);
  }
}

type Raw = Record<string, unknown>;
const str = (v: unknown): string | null => typeof v === "string" ? v : null;

/** A time as `HH:MM`, or `HH:MM:00`, whose seconds are dropped. */
const TIME = /^([01]\d|2[0-3]):([0-5]\d)(?::00)?$/;

/**
 * Weekday numbers (0 is mon) for days as `amp boxes schedule --days` takes
 * them, lists and ranges that may wrap past Sunday, such as fri-mon. Null
 * when they aren't that.
 */
function expandDays(days: string): number[] | null {
  const text = days.toLowerCase();
  if (!DAYS.test(text)) return null;
  const set = new Set<number>();
  for (const part of text.split(",")) {
    const [a, b = a] = part.split("-").map((d) => WEEKDAYS.indexOf(d));
    for (let d = a;; d = (d + 1) % 7) {
      set.add(d);
      if (d === b) break;
    }
  }
  return [...set].sort((x, y) => x - y);
}

/**
 * Days in words, in week order: "daily" for none or all seven, runs of
 * three or more as a range (mon-fri), the rest listed (sat,sun).
 */
function daysText(days: number[]): string {
  if (days.length === 0 || days.length === 7) return "daily";
  const parts: string[] = [];
  for (let i = 0; i < days.length;) {
    let j = i;
    while (j + 1 < days.length && days[j + 1] === days[j] + 1) j++;
    if (j - i >= 2) parts.push(`${WEEKDAYS[days[i]]}-${WEEKDAYS[days[j]]}`);
    else for (let k = i; k <= j; k++) parts.push(WEEKDAYS[days[k]]);
    i = j + 1;
  }
  return parts.join(",");
}

/**
 * A schedule's `days`: empty for every day when there are none (missing or
 * null, as `--days` left out), or null when it can't be read. An empty list
 * or text is unreadable: nothing says it means every day (#314 L2).
 */
function readDays(days: unknown): number[] | null {
  if (days === null || days === undefined) return [];
  if (days === "") return null;
  if (typeof days === "string") return expandDays(days);
  if (!Array.isArray(days) || !days.every((d) => typeof d === "string")) {
    return null;
  }
  return days.length ? expandDays(days.join(",")) : null;
}

/** The keys Amp's Box documentation gives a schedule; any other is unknown. */
const SCHEDULE_KEYS = [
  "start",
  "stop",
  "timeZone",
  "days",
  "nextStart",
  "nextStop",
];

/**
 * How the listing shows a box's schedule: "none" for `null`; its window, days
 * and zone, such as "08:00-18:00 mon-fri Europe/London", when it has the
 * shape Amp's Box documentation gives (`start`, `stop`, `timeZone` and
 * `days`, with `nextStart` and `nextStop` not shown); else "schedule
 * unreadable", also when the field is missing. It never shows a guessed
 * time: one part it can't read, or any key the documentation doesn't give,
 * such as `enabled`, makes the whole schedule unreadable (ADR 0006, which
 * replaces part of ADR 0003).
 */
export function scheduleText(schedule: unknown): string {
  if (schedule === null) return "none";
  const unreadable = "schedule unreadable";
  // Also a missing field: never "none", since every sample has it.
  if (typeof schedule !== "object") return unreadable;
  const s = schedule as Raw;
  // A key Amp doesn't document may change what the window means (#314 L1).
  if (Object.keys(s).some((k) => !SCHEDULE_KEYS.includes(k))) {
    return unreadable;
  }
  const start = TIME.exec(str(s.start) ?? "");
  const stop = TIME.exec(str(s.stop) ?? "");
  const zone = str(s.timeZone);
  const days = readDays(s.days);
  if (!start || !stop || zone === null || !ZONE.test(zone) || !days) {
    return unreadable;
  }
  return `${start[1]}:${start[2]}-${stop[1]}:${stop[2]} ${
    daysText(days)
  } ${zone}`;
}

/**
 * Projected US dollars for 30 days: the size's price for a box that runs all
 * the time, $0 for one with no schedule stopped for any reason, as agreed.
 * Null when it can't be told, including any box with a schedule, even one
 * stopped by hand: the schedule is shown, but its share of the week isn't
 * costed yet (ADR 0003, ADR 0006).
 */
export function projectedCost(
  size: string,
  schedule: unknown,
  stoppedReason: string | null,
): number | null {
  const price = PRICE_PER_30_DAYS[size];
  if (price === undefined) return null;
  // Any schedule makes the cost unknown, even for a box stopped by hand,
  // since a schedule may start it again (ADR 0003).
  if (schedule !== null) return null;
  if (stoppedReason !== null && stoppedReason !== "schedule") return 0;
  return price;
}

const usd = (n: number): string => `$${n.toFixed(2)}`;

function toDeployments(raw: unknown): Array<z.infer<typeof DeploymentSchema>> {
  return (Array.isArray(raw) ? raw : []).map((d: Raw) => ({
    name: str(d.name) ?? "?",
    status: str(d.status) ?? "unknown",
    commit: (str(d.deployedCommitSHA) ?? "none").slice(0, 7),
  }));
}

/**
 * Report my Amp Boxes with their status, deployments, deployed commit and projected 30-day cost, and, only when an input names a box or deployment, deploy to it, restart its services or stop it, then read the result back.
 *
 * This lists; `act` does the changes the inputs ask for.
 */
export async function run(
  args: RunArgs,
  _settings: GlobalArgs,
  amp: Amp = behaviour.amp,
): Promise<Box[]> {
  const listed = await callJson(amp, ["boxes", "list"]);
  const boxes = (Array.isArray(listed) ? listed : []) as Raw[];
  const items = await Promise.all(boxes.map(async (b): Promise<Box> => {
    const box = `${str(b.namespace)}/${str(b.name)}`;
    const stopped = b.stopped as Raw | null | undefined;
    const stoppedReason = stopped ? (str(stopped.reason) ?? "unknown") : null;
    const size = str(b.size) ?? "unknown";
    const deployments = toDeployments(
      await callJson(amp, ["boxes", "deployments", box]),
    );
    const projectedUsd = projectedCost(size, b.schedule, stoppedReason);
    const schedule = scheduleText(b.schedule);
    return {
      box,
      status: stoppedReason === null ? "running" : "stopped",
      stoppedReason,
      size,
      schedule,
      deployments,
      deploymentsText: deployments.length
        ? deployments.map((d) => `${d.name} (${d.status}, ${d.commit})`).join(
          ", ",
        )
        : "no deployments",
      projectedUsd,
      projectedText: projectedUsd === null ? "unknown" : usd(projectedUsd),
    };
  }));
  return args.runningOnly ? items.filter((i) => i.status === "running") : items;
}

/** The total of the boxes' known projected costs, and its text. */
export function total(items: Box[]): { totalUsd: number; totalText: string } {
  const known = items.filter((i) => i.projectedUsd !== null);
  const sum = Math.round(known.reduce((s, i) => s + i.projectedUsd!, 0) * 100) /
    100;
  const unknown = items.length - known.length;
  return {
    totalUsd: sum,
    totalText: unknown
      ? `${usd(sum)} (not counting ${unknown} box${
        unknown === 1 ? "" : "es"
      } of unknown cost)`
      : usd(sum),
  };
}

interface Target {
  box: string;
  deployment: string;
}

function deploymentTarget(input: string, what: string): Target {
  const m = DEPLOYMENT.exec(input);
  if (!m) {
    throw new Error(`${what} must be a deployment as namespace/box/deployment`);
  }
  return { box: m[1], deployment: m[2] };
}

async function findDeployment(amp: Amp, t: Target): Promise<Raw | undefined> {
  const list = await callJson(amp, ["boxes", "deployments", t.box]);
  return (Array.isArray(list) ? list as Raw[] : []).find((d) =>
    d.name === t.deployment
  );
}

/** Why the box is stopped, or null while it runs. Fails for a box that doesn't exist. */
async function stoppedReason(amp: Amp, box: string): Promise<string | null> {
  const shown = await callJson(amp, ["boxes", "show", box]) as Raw;
  const stopped = shown?.stopped as Raw | null | undefined;
  return stopped ? (str(stopped.reason) ?? "unknown") : null;
}

async function isStopped(amp: Amp, box: string): Promise<boolean> {
  return (await stoppedReason(amp, box)) !== null;
}

async function serviceUnits(amp: Amp, t: Target): Promise<string> {
  const found = await findDeployment(amp, t);
  if (!found) {
    throw new Error(`There is no deployment ${t.deployment} on ${t.box}`);
  }
  const id = str(found.id) ?? "";
  if (!UUID.test(id)) {
    throw new Error(
      `Deployment ${t.deployment} on ${t.box} has an unexpected id`,
    );
  }
  return `amp-box-deploy-${id}-svc-*`;
}

async function showLogs(
  amp: Amp,
  t: Target,
  lines: number,
  show: Show,
): Promise<void> {
  const units = await serviceUnits(amp, t);
  const out = await call(amp, [
    "boxes",
    "exec",
    t.box,
    `sudo journalctl -u '${units}' -n ${lines} --no-pager`,
  ]);
  show(`Last ${lines} log lines of ${t.box}/${t.deployment}:\n${out}`);
}

/**
 * Does what the inputs ask, only when an input names a box or deployment:
 * deploy, restart, show logs, stop, then a schedule change, in that order.
 * Every target is checked before anything runs. The schedule change happens
 * only with `approve: true`; without it the line says what it would change.
 * Returns one line per action; log lines go to `show` and are never
 * returned.
 */
export async function act(
  args: RunArgs,
  amp: Amp = behaviour.amp,
  show: Show = toStderr,
): Promise<string[]> {
  const deploy = args.deploy ? deploymentTarget(args.deploy, "deploy") : null;
  const restart = args.restart
    ? deploymentTarget(args.restart, "restart")
    : null;
  const logs = args.logs ? deploymentTarget(args.logs, "logs") : null;
  if (args.stop && !BOX.test(args.stop)) {
    throw new Error("stop must be a box as namespace/box");
  }
  const schedule = scheduleChange(args);
  if (deploy) {
    if (!args.checkout.startsWith("/")) {
      throw new Error(
        "deploy needs checkout, the absolute path of a git checkout",
      );
    }
    const info = await Deno.stat(args.checkout).catch(() => null);
    if (!info?.isDirectory) {
      throw new Error(`checkout ${args.checkout} is not a directory`);
    }
  }
  const lines = Math.min(200, Math.max(1, args.logLines));
  const actions: string[] = [];
  try {
    await doActions(args, amp, show, actions, { deploy, restart, logs, lines });
    if (schedule) await changeSchedule(amp, schedule, args.approve, actions);
  } catch (e) {
    const done = actions.length
      ? ` (done before it: ${actions.join("; ")})`
      : "";
    throw new Error(`${(e as Error).message}${done}`);
  }
  return actions;
}

async function doActions(
  args: RunArgs,
  amp: Amp,
  show: Show,
  actions: string[],
  { deploy, restart, logs, lines }: {
    deploy: Target | null;
    restart: Target | null;
    logs: Target | null;
    lines: number;
  },
): Promise<void> {
  if (deploy) {
    const why = await stoppedReason(amp, deploy.box);
    if (why !== null && why !== "schedule") {
      throw new Error(
        `${deploy.box} is stopped (${why}); start it before deploying`,
      );
    }
    const before = await findDeployment(amp, deploy);
    if (!before) {
      throw new Error(
        `There is no deployment ${deploy.deployment} on ${deploy.box}; amp-box deploys only to an existing one`,
      );
    }
    const root = str(before.root);
    await call(amp, [
      "boxes",
      "deploy",
      "--on",
      deploy.box,
      "--name",
      deploy.deployment,
      ...(root ? ["--root", root] : []),
    ], args.checkout);
    const after = await findDeployment(amp, deploy);
    const commit = (str(after?.deployedCommitSHA) ?? "no commit").slice(0, 7);
    actions.push(
      `Deployed ${commit} to ${args.deploy}: ${
        str(after?.status) ?? "not found"
      }`,
    );
  }
  for (const [t, restarting] of [[restart, true], [logs, false]] as const) {
    if (!t) continue;
    const name = `${t.box}/${t.deployment}`;
    if (await isStopped(amp, t.box)) {
      actions.push(
        `${t.box} is stopped, so ${name} was not ${
          restarting ? "restarted" : "read"
        }`,
      );
      continue;
    }
    if (restarting) {
      const units = await serviceUnits(amp, t);
      await call(amp, [
        "boxes",
        "exec",
        t.box,
        `sudo systemctl restart '${units}'`,
      ]);
      actions.push(`Restarted ${name}'s services`);
    }
    await showLogs(amp, t, lines, show);
    actions.push(`Showed the last ${lines} log lines of ${name} (not stored)`);
  }
  if (args.stop) {
    await stoppedReason(amp, args.stop);
    await call(amp, ["boxes", "stop", args.stop]);
    actions.push(
      `Stopped ${args.stop}: ${
        (await isStopped(amp, args.stop)) ? "now stopped" : "still running"
      }`,
    );
  }
}

/** A schedule change a run asks for, checked before anything runs. */
export interface ScheduleChange {
  box: string;
  /** The `amp boxes schedule` options, after the box. */
  flags: string[];
  /** In words, such as "08:00-18:00 mon-fri Europe/London" or "none". */
  text: string;
}

const DAY = `(?:${WEEKDAYS.join("|")})`;
const DAYS = new RegExp(`^${DAY}(?:-${DAY})?(?:,${DAY}(?:-${DAY})?)*$`);
/** An IANA zone such as Europe/London or America/Argentina/Buenos_Aires, or UTC. */
const ZONE = /^(?:UTC|[A-Z][A-Za-z_]+(?:\/[A-Z][A-Za-z0-9_+-]*){1,2})$/;

/**
 * The schedule change the inputs ask for, or null when they ask for none.
 * Any schedule input without `schedule` naming a box is refused, so nothing
 * changes by accident (AC4).
 */
export function scheduleChange(args: RunArgs): ScheduleChange | null {
  const given = args.scheduleOn || args.scheduleOff || args.scheduleDays ||
    args.scheduleTz || args.scheduleClear;
  if (!args.schedule) {
    if (given) {
      throw new Error(
        "scheduleOn, scheduleOff, scheduleDays, scheduleTz and scheduleClear need schedule, the box as namespace/box",
      );
    }
    return null;
  }
  if (!BOX.test(args.schedule)) {
    throw new Error("schedule must be a box as namespace/box");
  }
  if (args.scheduleClear) {
    if (
      args.scheduleOn || args.scheduleOff || args.scheduleDays ||
      args.scheduleTz
    ) {
      throw new Error("scheduleClear can't be given with a new schedule");
    }
    return { box: args.schedule, flags: ["--clear"], text: "none" };
  }
  if (!HHMM.test(args.scheduleOn) || !HHMM.test(args.scheduleOff)) {
    throw new Error(
      "a schedule needs scheduleOn and scheduleOff as HH:MM, or scheduleClear",
    );
  }
  if (args.scheduleOn === args.scheduleOff) {
    throw new Error("scheduleOn and scheduleOff must differ");
  }
  if (!ZONE.test(args.scheduleTz)) {
    throw new Error(
      "a schedule needs scheduleTz, an IANA time zone such as Europe/London",
    );
  }
  const days = args.scheduleDays.toLowerCase();
  if (days && !DAYS.test(days)) {
    throw new Error("scheduleDays must be weekdays such as mon-fri or sat,sun");
  }
  return {
    box: args.schedule,
    flags: [
      "--on",
      args.scheduleOn,
      "--off",
      args.scheduleOff,
      ...(days ? ["--days", days] : []),
      "--tz",
      args.scheduleTz,
    ],
    // The same words the listing shows, so the read-back can confirm it.
    text: `${args.scheduleOn}-${args.scheduleOff} ${
      daysText(expandDays(days || "mon-sun")!)
    } ${args.scheduleTz}`,
  };
}

/** The box's schedule as the listing shows it, read with `amp boxes show`. */
async function scheduleOf(amp: Amp, box: string): Promise<string> {
  const shown = await callJson(amp, ["boxes", "show", box]) as Raw | null;
  return scheduleText(shown?.schedule);
}

/**
 * Sets or clears one box's schedule, only with approval, and records its
 * schedule before and after. Without approval it reads the box and says what
 * it would change, changing nothing.
 */
async function changeSchedule(
  amp: Amp,
  c: ScheduleChange,
  approve: boolean,
  actions: string[],
): Promise<void> {
  const before = await scheduleOf(amp, c.box);
  if (!approve) {
    actions.push(
      `Would set ${c.box}'s schedule to ${c.text} (now ${before}); nothing changed. Run again with approve: true to change it`,
    );
    return;
  }
  await call(amp, ["boxes", "schedule", c.box, ...c.flags]);
  let after: string;
  try {
    after = await scheduleOf(amp, c.box);
  } catch (e) {
    // amp said the change was made; say so, even though it can't be read back.
    actions.push(
      `Ran amp boxes schedule for ${c.box} (${c.text}); amp said it was done, but it couldn't be read back`,
    );
    throw e;
  }
  // Confirmed only when the read-back shows what was asked for: none after a
  // clear, the same times, days and zone after a set (ADR 0006).
  const confirmed = after === c.text;
  actions.push(
    confirmed
      ? `Set ${c.box}'s schedule to ${c.text}: before ${before}; read back ${after}`
      : `Ran amp boxes schedule for ${c.box} (${c.text}), but it is not confirmed: before ${before}; read back ${after}`,
  );
}

/** What the run method calls. Tests swap `run` here to check the wiring without the real behaviour. */
export const behaviour = { run, act, amp: realAmp };

interface MethodContext {
  globalArgs: GlobalArgs;
  writeResource: (
    specName: string,
    name: string,
    data: Record<string, unknown>,
  ) => Promise<{ name: string }>;
}

/** The `@puddleworks/amp-box` model: one `run` method that writes one result. */
export const model = {
  type: "@puddleworks/amp-box",
  version: "2026.12.28.1",
  globalArguments: GlobalArgsSchema,
  upgrades: [
    {
      toVersion: "2026.12.23.1",
      description:
        "Adds the run schedule inputs (schedule, scheduleOn, scheduleOff, scheduleDays, scheduleTz, scheduleClear, approve), all defaulted; no setting changes",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.24.1",
      description:
        "Fixes the README's schedule example to `swamp behavior run`; no setting or input changes",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.24.2",
      description:
        "Fixes the README's create command to `swamp behavior create`; no setting or input changes",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.24.3",
      description: "Only the tests changed; no setting or input changes",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
    {
      toVersion: "2026.12.28.1",
      description:
        "Shows each box's schedule (times, days and time zone) and confirms a change only when the read-back matches; the run inputs refuse unknown keys. No setting or input changes (#314, ADR 0006)",
      upgradeAttributes: (old: Record<string, unknown>) => old,
    },
  ],
  resources: {
    result: {
      description:
        'Each Amp Box with its status (running or stopped), size, schedule, deployments with their deployed commit, and projected 30-day cost worked out from its size, schedule and running state (a stopped box costs $0), and the total; "No Amp boxes available" when there are none. When an action input is given, also what that action did and the box or deployment status read back. Log lines are shown in the run log only and never stored.',
      schema: ResultSchema,
      lifetime: "infinite" as const,
      garbageCollection: 20,
    },
  },
  methods: {
    run: {
      description:
        "Report my Amp Boxes with their status, deployments, deployed commit and projected 30-day cost, and, only when an input names a box or deployment, deploy to it, restart its services or stop it, then read the result back.",
      arguments: RunArgsSchema,
      execute: async (args: RunArgs, context: MethodContext) => {
        const actions = await behaviour.act(args);
        const items = await behaviour.run(args, context.globalArgs);
        const result: Result = {
          args,
          items,
          ...total(items),
          actions,
          ranAt: new Date().toISOString(),
        };
        const handle = await context.writeResource("result", "result", result);
        return { dataHandles: [handle] };
      },
    },
  },
};
