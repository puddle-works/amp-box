/**
 * @puddleworks/amp-box — Amp Box management and cost
 *
 * Report my Amp Boxes with their status, deployments, deployed commit and projected 30-day cost, and, only when an input names a box or deployment, deploy to it, restart its services or stop it, then read the result back.
 *
 * Output: Each Amp Box with its status (running or stopped), size, schedule, deployments with their deployed commit, and projected 30-day cost worked out from its size, schedule and running state (a stopped box costs $0), and the total; "No Amp boxes available" when there are none. When an action input is given, also what that action did and the box or deployment status read back. Log lines are shown in the run log only and never stored.
 *
 * Out of scope:
 * - Creating, deleting or resizing boxes
 * - Changing a box's daily run schedule or custom domains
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

/** Arguments for `run` — one per specification input. */
export const RunArgsSchema = z.object({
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

/** The real `amp` CLI, signed in as whoever runs swamp. */
export const realAmp: Amp = async (args, opts) => {
  // swamp-quality-ignore deno-command: driving the amp CLI is the purpose of this extension; arguments are passed as an array, never through a shell
  const out = await new Deno.Command("amp", {
    args,
    cwd: opts?.cwd,
    stdout: "piped",
    stderr: "piped",
  }).output();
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

function minutes(hhmm: string): number | null {
  const m = HHMM.exec(hhmm);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** Days a schedule runs on, from `["mon","wed"]` or `"mon-fri"` or `"sat,sun"`. */
function scheduleDays(days: unknown): string[] | null {
  if (days === undefined || days === null) return WEEKDAYS;
  const parts = Array.isArray(days)
    ? days
    : typeof days === "string"
    ? days.split(",")
    : null;
  if (!parts) return null;
  const out = new Set<string>();
  for (const part of parts) {
    if (typeof part !== "string") return null;
    const [from, to] = part.trim().toLowerCase().split("-");
    const a = WEEKDAYS.indexOf(from);
    const b = to === undefined ? a : WEEKDAYS.indexOf(to);
    if (a < 0 || b < 0) return null;
    for (let i = a;; i = (i + 1) % 7) {
      out.add(WEEKDAYS[i]);
      if (i === b) break;
    }
  }
  return WEEKDAYS.filter((d) => out.has(d));
}

/** A schedule's daily window and days, or null when it can't be read. */
export function readSchedule(
  schedule: unknown,
): { start: string; stop: string; days: string[]; text: string } | null {
  if (typeof schedule !== "object" || schedule === null) return null;
  const s = schedule as Raw;
  const start = str(s.start) ?? str(s.on);
  const stop = str(s.stop) ?? str(s.off);
  const days = scheduleDays(s.days);
  if (!start || !stop || !days || days.length === 0) return null;
  const a = minutes(start);
  const b = minutes(stop);
  if (a === null || b === null || a === b) return null;
  const zone = str(s.timeZone) ?? str(s.time_zone) ?? str(s.tz);
  const when = days.length === 7 ? "daily" : days.join(",");
  return {
    start,
    stop,
    days,
    text: `${start}-${stop} ${when}${zone ? ` ${zone}` : ""}`,
  };
}

/**
 * Projected US dollars for 30 days: the size's price, or its share under a
 * schedule. A box its schedule stopped keeps its share, since the schedule
 * starts it again; a box stopped for any other reason costs $0, as agreed.
 * Null when it can't be told.
 */
export function projectedCost(
  size: string,
  schedule: unknown,
  stoppedReason: string | null,
): number | null {
  const price = PRICE_PER_30_DAYS[size];
  if (price === undefined) return null;
  if (stoppedReason !== null && stoppedReason !== "schedule") return 0;
  if (schedule === null || schedule === undefined) return price;
  const window = readSchedule(schedule);
  if (!window) return null;
  const hours =
    ((minutes(window.stop)! - minutes(window.start)! + 1440) % 1440) / 60;
  return price * (hours / 24) * (window.days.length / 7);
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
    const schedule = b.schedule === null || b.schedule === undefined
      ? "always on"
      : readSchedule(b.schedule)?.text ?? "schedule unreadable";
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
 * deploy, restart, show logs, stop, in that order. Every target is checked
 * before anything runs. Returns one line per action; log lines go to `show`
 * and are never returned.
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
  version: "2026.12.09.1",
  globalArguments: GlobalArgsSchema,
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
