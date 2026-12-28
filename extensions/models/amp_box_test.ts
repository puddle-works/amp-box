/**
 * Tests for @puddleworks/amp-box.
 *
 * Run with the "Test it" command in README.md.
 *
 * @module
 */
import { assert, assertEquals } from "jsr:@std/assert@1.0.19";
import { z } from "npm:zod@4";
import { assertSpyCallArgs, stub } from "jsr:@std/testing@1.0.21/mock";
import {
  behaviour,
  type GlobalArgs,
  GlobalArgsSchema,
  model,
  ResultSchema,
  RunArgsSchema,
} from "./amp_box.ts";

/** Values for the required inputs. */
const REQUIRED = {};

/**
 * Placeholders that only need to pass the schema: these tests stub `run`.
 * Tests of the real behaviour call `run` with working settings of their own.
 */
const SETTINGS: GlobalArgs = {};

Deno.test("model type matches the app spec", () => {
  assertEquals(model.type, "@puddleworks/amp-box");
});

Deno.test("run arguments are exactly the specification inputs", () => {
  assertEquals(Object.keys(RunArgsSchema.shape).sort(), [
    "approve",
    "checkout",
    "deploy",
    "logLines",
    "logs",
    "restart",
    "runningOnly",
    "schedule",
    "scheduleClear",
    "scheduleDays",
    "scheduleOff",
    "scheduleOn",
    "scheduleTz",
    "stop",
  ]);
});

Deno.test("run arguments take the model's settings swamp passes with them, and refuse any other key", () => {
  // swamp hands a method the settings with its inputs (#146 BL-69). Every
  // setting is a run argument too, with the setting's own type, optional.
  const shape = RunArgsSchema.shape as Record<string, z.ZodType>;
  for (const key of Object.keys(GlobalArgsSchema.shape)) {
    assert(key in shape, key);
    // Optional: swamp may pass the setting or not.
    assertEquals(shape[key].safeParse(undefined).success, true, key);
  }
  assertEquals(
    RunArgsSchema.safeParse({ ...REQUIRED, ...SETTINGS }).success,
    true,
  );
  // Strict: a mistyped input is refused, never dropped without a word.
  for (const typo of ["aprove", "scheduleTZ", "runningonly"]) {
    const r = RunArgsSchema.safeParse({ ...REQUIRED, [typo]: true });
    assertEquals(r.success, false, typo);
    assertStringIncludes(JSON.stringify(r.error?.issues), typo);
  }
});

Deno.test("Y1028 a-2: RunArgsSchema is a literal z.strictObject in the source, with every setting written out", async () => {
  // swamp's push reads a method's arguments from the source text, and lists
  // none for a schema built by a call or a spread (partial-method-listing).
  const src = await Deno.readTextFile(new URL("./amp_box.ts", import.meta.url));
  const start = src.indexOf("export const RunArgsSchema = z.strictObject({\n");
  assert(start >= 0, "RunArgsSchema is not defined with z.strictObject({");
  const block = src.slice(start, src.indexOf("\n});\n", start));
  assertEquals(block.includes("..."), false, "no spread in RunArgsSchema");
  // A future setting must be written out here, so it can't be left out.
  for (const key of Object.keys(GlobalArgsSchema.shape)) {
    assertStringIncludes(block, `\n  ${key}: `, key);
  }
  for (const key of Object.keys(RunArgsSchema.shape)) {
    assertStringIncludes(block, `\n  ${key}: `, key);
  }
});

Deno.test("run arguments apply the specification defaults", () => {
  assertEquals(RunArgsSchema.parse(REQUIRED), {
    runningOnly: false,
    logs: "",
    logLines: 15,
    restart: "",
    stop: "",
    deploy: "",
    checkout: "",
    schedule: "",
    scheduleOn: "",
    scheduleOff: "",
    scheduleDays: "",
    scheduleTz: "",
    scheduleClear: false,
    approve: false,
  });
});

Deno.test("run arguments reject values of the wrong type", () => {
  const wrong: Array<[string, unknown]> = [
    ["runningOnly", "yes"],
    ["logs", 1],
    ["logLines", 1.5],
    ["restart", 1],
    ["stop", 1],
    ["deploy", 1],
    ["checkout", 1],
    ["schedule", 1],
    ["scheduleClear", "yes"],
    ["approve", "true"],
  ];
  for (const [name, value] of wrong) {
    assertEquals(
      RunArgsSchema.safeParse({ ...REQUIRED, [name]: value }).success,
      false,
      name,
    );
  }
});

Deno.test("run writes one result resource with the arguments it ran with", async () => {
  using runStub = stub(behaviour, "run", () => Promise.resolve([]));
  const args = RunArgsSchema.parse(REQUIRED);
  const writes: Array<
    { specName: string; name: string; data: Record<string, unknown> }
  > = [];
  const out = await model.methods.run.execute(args, {
    globalArgs: SETTINGS,
    // Like swamp's store, refuses the reserved name `latest` in any case (review H1).
    writeResource: (specName, name, data) => {
      if (/^latest$/i.test(name)) throw new Error(`reserved name ${name}`);
      writes.push({ specName, name, data });
      return Promise.resolve({ name });
    },
  });
  assertEquals(out.dataHandles.length, 1);
  assertSpyCallArgs(runStub, 0, [args, SETTINGS]);
  assertEquals(writes.length, 1);
  assertEquals(writes[0].specName, "result");
  assertEquals(writes[0].name, "result");
  assertEquals(writes[0].data.args, args);
  assertEquals(ResultSchema.safeParse(writes[0].data).success, true);
});

// --- Tests of the behaviour, against a fake `amp` CLI. ---

import { assertRejects, assertStringIncludes } from "jsr:@std/assert@1.0.19";
import { act, type Amp, projectedCost, run, total } from "./amp_box.ts";

const ID1 = "00000000-0000-4000-8000-0000000000d1";

interface FakeBox {
  namespace: string;
  name: string;
  size: string;
  schedule?: unknown;
  stopped?: { reason: string; at: string } | null;
  deployments?: Array<Record<string, unknown>>;
}

/** A box as `amp boxes list` and `show` print it, shaped like box-a's real JSON. */
function real(b: FakeBox): Record<string, unknown> {
  return {
    id: "00000000-0000-4000-8000-0000000000b1",
    name: b.name,
    namespace: b.namespace,
    ownerUserID: "user_SECRET",
    ownerWorkspaceID: null,
    backend: "gce",
    repositoryURL: null,
    branch: null,
    port: 3000,
    status: "idle",
    deployedCommitSHA: null,
    deployedAt: null,
    error: null,
    size: b.size,
    awakeUntil: null,
    schedule: b.schedule ?? null,
    stopped: b.stopped ?? null,
    runnerID: "box-00000000-0000-4000-8000-0000000000b1",
    workingDirectory: "~/workspace",
    environmentFile: "~/.config/amp/SECRET.env",
    url: `https://${b.name}--${b.namespace}.onamp.dev/`,
  };
}

/** A fake CLI over some boxes: records every call, and stop really stops. */
function fakeAmp(boxes: FakeBox[], logText = "LOG-LINE-SECRET\n") {
  const calls: string[][] = [];
  const amp: Amp = (args) => {
    calls.push(args);
    const ok = (v: unknown) =>
      Promise.resolve({
        code: 0,
        stdout: typeof v === "string" ? v : JSON.stringify(v),
        stderr: "",
      });
    const find = (ref: string) =>
      boxes.find((b) => `${b.namespace}/${b.name}` === ref);
    const [, cmd, ref] = args;
    if (cmd === "deploy") return ok("deployed");
    if (cmd === "list") {
      return ok(boxes.map(real));
    }
    const box = find(ref);
    if (!box) {
      return Promise.resolve({ code: 1, stdout: "", stderr: "no such box\n" });
    }
    if (cmd === "deployments") return ok(box.deployments ?? []);
    if (cmd === "show") return ok(real(box));
    if (cmd === "stop") {
      box.stopped = { reason: "manual", at: "2026-12-09T00:00:00Z" };
      return ok("stopped");
    }
    if (cmd === "exec") {
      return ok(args[3].includes("journalctl") ? logText : "");
    }
    return Promise.resolve({ code: 1, stdout: "", stderr: "unexpected" });
  };
  return { amp, calls };
}

const RUNNING: FakeBox = {
  namespace: "example",
  name: "box-a",
  size: "b1.small",
  deployments: [
    {
      id: ID1,
      name: "app",
      status: "ready",
      deployedCommitSHA: "dc0fd3aabe9c1f5f",
      root: "",
    },
    {
      id: "00000000-0000-4000-8000-0000000000d2",
      name: "app-events",
      status: "ready",
      deployedCommitSHA: "abc1234ffff",
      root: "receiver",
    },
  ],
};
const STOPPED: FakeBox = {
  namespace: "example",
  name: "box-b",
  size: "b1.medium",
  stopped: { reason: "manual", at: "2026-12-05T09:32:03Z" },
};
const box = (b: FakeBox): FakeBox => structuredClone(b);
const args = (over: Record<string, unknown> = {}) => RunArgsSchema.parse(over);

Deno.test("review H2: amp printing something that isn't JSON fails, never an empty list", async () => {
  const notJson: Amp = () =>
    Promise.resolve({
      code: 0,
      stdout: "Signed out. Run amp login.\n",
      stderr: "",
    });
  await assertRejects(
    () => run(args(), SETTINGS, notJson),
    Error,
    "amp boxes list did not print JSON",
  );
});

Deno.test("AC1: lists each box with status, deployments, commit, cost and the total", async () => {
  const { amp } = fakeAmp([box(RUNNING), box(STOPPED)]);
  const items = await run(args(), SETTINGS, amp);
  assertEquals(items.map((i) => [i.box, i.status, i.projectedText]), [
    ["example/box-a", "running", "$30.00"],
    ["example/box-b", "stopped", "$0.00"],
  ]);
  assertEquals(items[0].deployments, [
    { name: "app", status: "ready", commit: "dc0fd3a" },
    { name: "app-events", status: "ready", commit: "abc1234" },
  ]);
  assertEquals(items[0].schedule, "none");
  assertEquals(total(items), { totalUsd: 30, totalText: "$30.00" });
});

Deno.test("AC2: runningOnly lists only running boxes and totals them", async () => {
  const running = { ...box(RUNNING), size: "b1.large" };
  const { amp } = fakeAmp([running, box(STOPPED)]);
  const items = await run(args({ runningOnly: true }), SETTINGS, amp);
  assertEquals(items.map((i) => i.box), ["example/box-a"]);
  assertEquals(total(items).totalText, "$100.00");
});

Deno.test("AC3: no boxes, or none running when asked, gives no items, and both recipes say so exactly", async () => {
  const { amp } = fakeAmp([]);
  assertEquals(await run(args(), SETTINGS, amp), []);
  const { amp: allStopped } = fakeAmp([box(STOPPED)]);
  assertEquals(
    await run(args({ runningOnly: true }), SETTINGS, allStopped),
    [],
  );
  assertEquals((await run(args(), SETTINGS, allStopped)).length, 1);
  const files = [
    "workflow-amp-box-recipe.yaml",
    "workflow-amp-box-running-recipe.yaml",
  ];
  for (const f of files) {
    const text = await Deno.readTextFile(
      new URL(`../../workflows/${f}`, import.meta.url),
    );
    const tag = /puddlerouterRecipe: '(.*)'$/m.exec(text)![1].replaceAll(
      "''",
      "'",
    );
    assertEquals(JSON.parse(tag).empty, "No Amp boxes available", f);
  }
});

Deno.test("cost: a box with a schedule is unknown until its shape is seen, even stopped by hand, a manual stop costs $0, unknown is left out", async () => {
  // v2: no sample shows a populated schedule, so it can't be read (ADR 0003).
  const weekdays = {
    start: "09:00",
    stop: "18:00",
    days: ["mon", "tue", "wed", "thu", "fri"],
    timeZone: "Europe/London",
  };
  assertEquals(projectedCost("b1.large", weekdays, null), null);
  assertEquals(projectedCost("b1.large", weekdays, "schedule"), null);
  assertEquals(projectedCost("b1.large", weekdays, "manual"), null);
  assertEquals(projectedCost("b1.large", null, null), 100);
  assertEquals(projectedCost("b1.large", null, "schedule"), 100);
  assertEquals(projectedCost("b1.small", null, "manual"), 0);
  assertEquals(projectedCost("b9.huge", null, null), null);
  const { amp } = fakeAmp([box(RUNNING), {
    ...box(STOPPED),
    size: "b9.huge",
    stopped: null,
  }]);
  const items = await run(args(), SETTINGS, amp);
  assertEquals(items[1].projectedText, "unknown");
  assertEquals(
    total(items).totalText,
    "$30.00 (not counting 1 box of unknown cost)",
  );
});

Deno.test("running comes from stopped, not from the CLI's status", async () => {
  // The real stopped box-a reports status "idle"; so does a running box.
  const { amp } = fakeAmp([box(RUNNING), box(STOPPED)]);
  const items = await run(args(), SETTINGS, amp);
  assertEquals(items.map((i) => [i.status, i.stoppedReason]), [[
    "running",
    null,
  ], ["stopped", "manual"]]);
});

Deno.test("AC4: stop stops only that box and reads it back as stopped", async () => {
  const { amp, calls } = fakeAmp([box(RUNNING), box(STOPPED)]);
  const actions = await act(args({ stop: "example/box-a" }), amp, () => {});
  assertEquals(calls, [
    ["boxes", "show", "example/box-a"],
    ["boxes", "stop", "example/box-a"],
    ["boxes", "show", "example/box-a"],
  ]);
  assertEquals(actions, ["Stopped example/box-a: now stopped"]);
});

Deno.test("AC5: restart restarts that deployment's services, then shows its logs without storing them", async () => {
  const { amp, calls } = fakeAmp([box(RUNNING)]);
  const shown: string[] = [];
  const actions = await act(
    args({ restart: "example/box-a/app" }),
    amp,
    (t) => shown.push(t),
  );
  const execs = calls.filter((c) => c[1] === "exec").map((c) => c[3]);
  assertEquals(execs, [
    `sudo systemctl restart 'amp-box-deploy-${ID1}-svc-*'`,
    `sudo journalctl -u 'amp-box-deploy-${ID1}-svc-*' -n 15 --no-pager`,
  ]);
  assertStringIncludes(shown.join(""), "LOG-LINE-SECRET");
  assertEquals(actions.join("\n").includes("LOG-LINE-SECRET"), false);
});

Deno.test("AC5: a stopped box is not restarted, and nothing runs on it", async () => {
  const { amp, calls } = fakeAmp([{
    ...box(RUNNING),
    stopped: { reason: "manual", at: "x" },
  }]);
  const actions = await act(
    args({ restart: "example/box-a/app" }),
    amp,
    () => {},
  );
  assertEquals(calls.some((c) => c[1] === "exec"), false);
  assertStringIncludes(actions[0], "is stopped");
});

Deno.test("AC6: with no action inputs it makes no CLI call that changes anything", async () => {
  const { amp, calls } = fakeAmp([box(RUNNING), box(STOPPED)]);
  assertEquals(await act(args(), amp, () => {}), []);
  await run(args(), SETTINGS, amp);
  assertEquals([...new Set(calls.map((c) => c[1]))].sort(), [
    "deployments",
    "list",
  ]);
});

Deno.test("a malformed target or a deploy without a checkout is refused before any call", async () => {
  const bad: Array<Record<string, unknown>> = [
    { stop: "a; rm -rf /" },
    { stop: "example/box-a/app" },
    { restart: "example/box-a" },
    { logs: "example/box-a/$(id)" },
    { stop: "example/--help" },
    { stop: "-x/box-a" },
    { restart: "example/box-a/.." },
    { logs: "example/box-a/-n" },
    { deploy: "example/box-a/app" },
    { deploy: "example/box-a/app", checkout: "relative/path" },
    { deploy: "example/box-a/app", checkout: "/no/such/dir/anywhere" },
    { stop: "example/box-a", restart: "nope" },
  ];
  for (const input of bad) {
    const { amp, calls } = fakeAmp([box(RUNNING)]);
    await assertRejects(() => act(args(input), amp, () => {}));
    assertEquals(calls, [], JSON.stringify(input));
  }
});

Deno.test("deploy runs in the checkout with the deployment's root, and reads it back", async () => {
  const seen: Array<{ args: string[]; cwd?: string }> = [];
  const { amp: inner } = fakeAmp([box(RUNNING)]);
  const amp: Amp = (a, o) => {
    seen.push({ args: a, cwd: o?.cwd });
    return inner(a, o);
  };
  const dir = new URL(".", import.meta.url).pathname;
  const actions = await act(
    args({ deploy: "example/box-a/app-events", checkout: dir }),
    amp,
    () => {},
  );
  const deploy = seen.find((s) => s.args[1] === "deploy")!;
  assertEquals(deploy.args, [
    "boxes",
    "deploy",
    "--on",
    "example/box-a",
    "--name",
    "app-events",
    "--root",
    "receiver",
  ]);
  assertEquals(deploy.cwd, dir);
  assertEquals(actions, [
    "Deployed abc1234 to example/box-a/app-events: ready",
  ]);
});

Deno.test("deploy to a deployment the box doesn't list never deploys", async () => {
  const { amp, calls } = fakeAmp([box(RUNNING)]);
  const dir = new URL(".", import.meta.url).pathname;
  await assertRejects(
    () =>
      act(args({ deploy: "example/box-a/apz", checkout: dir }), amp, () => {}),
    Error,
    "no deployment apz",
  );
  assertEquals(calls.some((c) => c[1] === "deploy"), false);
});

Deno.test("deploy to a box stopped by hand is refused before any deploy", async () => {
  const { amp, calls } = fakeAmp([{
    ...box(RUNNING),
    stopped: { reason: "manual", at: "x" },
  }]);
  const dir = new URL(".", import.meta.url).pathname;
  await assertRejects(
    () =>
      act(args({ deploy: "example/box-a/app", checkout: dir }), amp, () => {}),
    Error,
    "is stopped (manual)",
  );
  assertEquals(calls.some((c) => c[1] === "deploy"), false);
});

Deno.test("stop of a box that doesn't exist stops nothing", async () => {
  const { amp, calls } = fakeAmp([box(RUNNING)]);
  await assertRejects(() => act(args({ stop: "example/nope" }), amp, () => {}));
  assertEquals(calls.some((c) => c[1] === "stop"), false);
});

Deno.test("each agreed phrase matches exactly one recipe", async () => {
  const files = [
    "workflow-amp-box-recipe.yaml",
    "workflow-amp-box-running-recipe.yaml",
  ];
  const patterns = await Promise.all(files.map(async (f) => {
    const text = await Deno.readTextFile(
      new URL(`../../workflows/${f}`, import.meta.url),
    );
    const tag = JSON.parse(
      /puddlerouterRecipe: '(.*)'$/m.exec(text)![1].replaceAll("''", "'"),
    );
    return new RegExp(`^(?:${tag.pattern})$`, "i");
  }));
  for (
    const phrase of [
      "list my amp boxes with cost",
      "which amp boxes are running",
    ]
  ) {
    assertEquals(patterns.filter((p) => p.test(phrase)).length, 1, phrase);
  }
});

Deno.test("deploy with an empty root passes no --root", async () => {
  const { amp, calls } = fakeAmp([box(RUNNING)]);
  const dir = new URL(".", import.meta.url).pathname;
  await act(
    args({ deploy: "example/box-a/app", checkout: dir }),
    amp,
    () => {},
  );
  assertEquals(calls.find((c) => c[1] === "deploy"), [
    "boxes",
    "deploy",
    "--on",
    "example/box-a",
    "--name",
    "app",
  ]);
});

Deno.test("a failure after an action names what was already done", async () => {
  const { amp: inner } = fakeAmp([box(RUNNING)]);
  const amp: Amp = (a, o) =>
    a[1] === "stop"
      ? Promise.resolve({ code: 1, stdout: "", stderr: "denied\n" })
      : inner(a, o);
  const dir = new URL(".", import.meta.url).pathname;
  await assertRejects(
    () =>
      act(
        args({
          deploy: "example/box-a/app",
          checkout: dir,
          stop: "example/box-a",
        }),
        amp,
        () => {},
      ),
    Error,
    "done before it: Deployed dc0fd3a",
  );
});

Deno.test("the written result keeps no ids, paths or log lines from the CLI", async () => {
  const { amp } = fakeAmp([box(RUNNING)]);
  const items = await run(args(), SETTINGS, amp);
  const text = JSON.stringify(items);
  for (const secret of ["user_SECRET", "SECRET.env", ID1, "LOG-LINE"]) {
    assertEquals(text.includes(secret), false, secret);
  }
});

Deno.test("a failed CLI call fails with the CLI's first stderr line", async () => {
  const amp: Amp = () =>
    Promise.resolve({ code: 1, stdout: "", stderr: "Not signed in\nmore\n" });
  await assertRejects(() => run(args(), SETTINGS, amp), Error, "Not signed in");
});

/** Whether each version is newer than the one before it, comparing 10 as more than 9. */
function oldestFirst(versions: string[]): boolean {
  const parts = versions.map((v) => v.split(".").map(Number));
  return parts.slice(1).every((next, i) => {
    const at = next.findIndex((n, k) => n !== parts[i][k]);
    return at >= 0 && next[at] > parts[i][at];
  });
}

// Review L1 (rev314-3c8057a): the manifest, the model and its last upgrade
// step name the same version, and every upgrade step keeps an instance's
// settings exactly as they are.
Deno.test("the manifest, model and last upgrade step name one version, and every upgrade step changes no setting", async () => {
  const manifest = await Deno.readTextFile(
    new URL("../../manifest.yaml", import.meta.url),
  );
  const version = manifest.match(/^version: "([^"]+)"$/m)?.[1];
  const steps = model.upgrades.map((u) => u.toVersion);
  assertEquals([version, model.version], [steps.at(-1), steps.at(-1)]);
  assertEquals(oldestFirst(steps), true, `not oldest first: ${steps}`);
  // The check itself: a repeated version is refused, and .10 comes after .9.
  assertEquals(oldestFirst(["2026.12.24.9", "2026.12.24.10"]), true);
  assertEquals(oldestFirst(["2026.12.24.10", "2026.12.24.9"]), false);
  assertEquals(oldestFirst(["2026.12.24.9", "2026.12.24.9"]), false);
  const settings = {
    amp: "canary-amp",
    nested: { keep: ["a", "b"] },
    count: 3,
  };
  for (const u of model.upgrades) {
    assertEquals(
      u.upgradeAttributes(structuredClone(settings)),
      settings,
      u.toVersion,
    );
  }
});

// The README tells users to create and run the instance with the
// `swamp behavior` spelling throughout, as the rest of swamp's docs do.
Deno.test("the README uses swamp behavior, not swamp model, for every command", async () => {
  const readme = await Deno.readTextFile(
    new URL("../../README.md", import.meta.url),
  );
  assertEquals(
    readme.split("\n").filter((l) => /\bswamp model\b/.test(l)),
    [],
  );
});
