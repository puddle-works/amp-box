/**
 * Version 2's run schedules (#314), against stand-in (e): an in-process fake
 * of the `Amp` seam that answers from redacted samples of the real CLI
 * (testdata/, placeholder names only) and records every call. No real amp
 * runs: the tests have read permission only.
 *
 * @module
 */
import {
  assert,
  assertEquals,
  assertFalse,
  assertRejects,
  assertStringIncludes,
} from "jsr:@std/assert@1.0.19";
import {
  act,
  type Amp,
  ampCommandOptions,
  ampEnvFor,
  ampEnvSource,
  realAmp,
  run,
  RunArgsSchema,
  scheduleText,
  total,
} from "./amp_box.ts";

const read = (name: string) =>
  JSON.parse(
    Deno.readTextFileSync(new URL(`./testdata/${name}`, import.meta.url)),
  );
const LIST = read("boxes-list.json") as Record<string, unknown>[];
const DEPLOYMENTS = read("boxes-deployments.json");
const B1 = "CANARY_NAMESPACE/CANARY_NAME_1";
const B2 = "CANARY_NAMESPACE/CANARY_NAME_2";
/** A schedule in some shape no sample has shown. */
const SOME_SCHEDULE = { canary: "a populated schedule, shape unknown" };

/**
 * Stand-in (e). `boxes schedule` sets the box's schedule to SOME_SCHEDULE,
 * or null with --clear, so a read-back sees the change.
 */
function fake(
  opts: {
    scheduleFails?: boolean;
    /** `boxes schedule` exits 0 but changes nothing. */
    scheduleNoop?: boolean;
    /** `boxes show` fails once a schedule call has run. */
    showFailsAfter?: boolean;
  } = {},
) {
  const boxes = structuredClone(LIST);
  const calls: string[][] = [];
  const find = (ref: string) =>
    boxes.find((b) => `${b.namespace}/${b.name}` === ref);
  const ok = (v: unknown) =>
    Promise.resolve({
      code: 0,
      stdout: typeof v === "string" ? v : JSON.stringify(v),
      stderr: "",
    });
  const amp: Amp = (args) => {
    calls.push(args);
    const [, cmd, ref] = args;
    if (cmd === "list") return ok(boxes);
    const box = find(ref);
    if (!box) {
      return Promise.resolve({ code: 1, stdout: "", stderr: "no such box\n" });
    }
    if (cmd === "show") {
      if (opts.showFailsAfter && calls.some((c) => c[1] === "schedule")) {
        return Promise.resolve({ code: 1, stdout: "", stderr: "Error: 502\n" });
      }
      return ok(box);
    }
    if (cmd === "deployments") return ok(DEPLOYMENTS);
    if (cmd === "stop") {
      box.stopped = { reason: "manual", at: "2026-01-01T12:00:00.000Z" };
      return ok("");
    }
    if (cmd === "schedule") {
      if (opts.scheduleFails) {
        return Promise.resolve({
          code: 1,
          stdout: "",
          stderr: "Error: invalid time zone\n",
        });
      }
      if (!opts.scheduleNoop) {
        box.schedule = args.includes("--clear") ? null : SOME_SCHEDULE;
      }
      return ok("");
    }
    return Promise.resolve({ code: 1, stdout: "", stderr: "unexpected\n" });
  };
  return { amp, calls, boxes };
}

const args = (over: Record<string, unknown> = {}) => RunArgsSchema.parse(over);
const SET = {
  schedule: B1,
  scheduleOn: "08:00",
  scheduleOff: "18:00",
  scheduleDays: "mon-fri",
  scheduleTz: "Europe/London",
};
const noShow = () => {};

Deno.test("AC1: the listing shows each box's schedule, or none, and a schedule it can't read says so", async () => {
  const f = fake();
  let items = await run(args(), {}, f.amp);
  assertEquals(items.map((i) => [i.box, i.schedule]), [
    [B1, "none"],
    [B2, "none"],
    ["CANARY_NAMESPACE/CANARY_NAME_3", "none"],
    ["CANARY_NAMESPACE/CANARY_NAME_4", "none"],
  ]);
  // A populated schedule, in a shape no sample has shown, is never "none".
  f.boxes[0].schedule = SOME_SCHEDULE;
  items = await run(args(), {}, f.amp);
  assertEquals(items[0].schedule, "schedule unreadable");
  assertEquals(items[0].projectedText, "unknown");
  assertStringIncludes(total(items).totalText, "not counting 1 box");
  // A box without the field isn't in the sampled shape: never "none".
  assertEquals(scheduleText(undefined), "schedule unreadable");
  // (box 3 runs; box 2 was stopped by hand.)
  delete f.boxes[2].schedule;
  items = await run(args(), {}, f.amp);
  assertEquals(items[2].schedule, "schedule unreadable");
  assertEquals(items[2].projectedText, "unknown");
  assertEquals(scheduleText({}), "schedule unreadable");
});

Deno.test("AC2: setting a named box's schedule, approved, changes only that box and reads it back", async () => {
  const f = fake();
  const actions = await act(args({ ...SET, approve: true }), f.amp, noShow);
  assertEquals(f.calls, [
    ["boxes", "show", B1],
    [
      "boxes",
      "schedule",
      B1,
      "--on",
      "08:00",
      "--off",
      "18:00",
      "--days",
      "mon-fri",
      "--tz",
      "Europe/London",
    ],
    ["boxes", "show", B1],
  ]);
  assertEquals(actions, [
    `Set ${B1}'s schedule to 08:00-18:00 mon-fri Europe/London: before none; read back schedule unreadable`,
  ]);
  // Only that box changed.
  assertEquals(f.boxes.map((b) => b.schedule !== null), [
    true,
    false,
    false,
    false,
  ]);
  // Without days, every day: no --days flag.
  const g = fake();
  const daily = await act(
    args({ ...SET, scheduleDays: "", approve: true }),
    g.amp,
    noShow,
  );
  assertEquals(g.calls[1], [
    "boxes",
    "schedule",
    B1,
    "--on",
    "08:00",
    "--off",
    "18:00",
    "--tz",
    "Europe/London",
  ]);
  assertStringIncludes(daily[0], "08:00-18:00 daily Europe/London");
});

Deno.test("AC3: clearing a named box's schedule, approved, leaves it with none, read back", async () => {
  const f = fake();
  f.boxes[1].schedule = SOME_SCHEDULE;
  const actions = await act(
    args({ schedule: B2, scheduleClear: true, approve: true }),
    f.amp,
    noShow,
  );
  assertEquals(f.calls, [
    ["boxes", "show", B2],
    ["boxes", "schedule", B2, "--clear"],
    ["boxes", "show", B2],
  ]);
  assertEquals(actions, [
    `Set ${B2}'s schedule to none: before schedule unreadable; read back none`,
  ]);
  assertEquals(f.boxes[1].schedule, null);
});

Deno.test("AC4: without a named box, or without approve, no schedule changes", async () => {
  // No schedule inputs: no schedule call at all.
  const f = fake();
  assertEquals(await act(args(), f.amp, noShow), []);
  assertEquals(f.calls, []);
  // Without approve: it reads the box and says what it would do, only.
  const g = fake();
  const preview = await act(args(SET), g.amp, noShow);
  assertEquals(g.calls, [["boxes", "show", B1]]);
  assertEquals(preview, [
    `Would set ${B1}'s schedule to 08:00-18:00 mon-fri Europe/London (now none); nothing changed. Run again with approve: true to change it`,
  ]);
  assertEquals(g.boxes[0].schedule, null);
  // What show gives without a schedule field reads as unreadable, too.
  const k = fake();
  delete k.boxes[0].schedule;
  const odd = await act(args(SET), k.amp, noShow);
  assertStringIncludes(odd[0], "(now schedule unreadable)");
  // A schedule input without a box is refused before any call.
  for (
    const over of [
      { scheduleOn: "08:00" },
      { scheduleClear: true, approve: true },
      { scheduleTz: "Europe/London" },
      { scheduleDays: "mon" },
      { scheduleOff: "18:00" },
    ]
  ) {
    const h = fake();
    await assertRejects(
      () => act(args(over), h.amp, noShow),
      Error,
      "need schedule, the box",
    );
    assertEquals(h.calls, [], JSON.stringify(over));
  }
});

Deno.test("a schedule change that isn't clear is refused before any call, naming why", async () => {
  const bad: [Record<string, unknown>, string][] = [
    [{ ...SET, schedule: "-rf/x" }, "schedule must be a box"],
    [{ ...SET, schedule: B1 + "/extra" }, "schedule must be a box"],
    [{ ...SET, scheduleOn: "8:00" }, "scheduleOn and scheduleOff as HH:MM"],
    [{ ...SET, scheduleOff: "24:00" }, "scheduleOn and scheduleOff as HH:MM"],
    [{ ...SET, scheduleOff: "" }, "scheduleOn and scheduleOff as HH:MM"],
    [{ ...SET, scheduleOff: "08:00" }, "must differ"],
    [{ ...SET, scheduleTz: "" }, "IANA time zone"],
    [{ ...SET, scheduleTz: "--clear" }, "IANA time zone"],
    [{ ...SET, scheduleTz: "../etc" }, "IANA time zone"],
    [{ ...SET, scheduleTz: "x Europe/London" }, "IANA time zone"],
    [{ ...SET, scheduleDays: "weekdays" }, "scheduleDays must be weekdays"],
    [{ ...SET, scheduleDays: "mon,--clear" }, "scheduleDays must be weekdays"],
    [{ ...SET, scheduleClear: true }, "can't be given with a new schedule"],
    [{ schedule: B1 }, "scheduleOn and scheduleOff as HH:MM, or scheduleClear"],
  ];
  for (const [over, why] of bad) {
    const f = fake();
    await assertRejects(
      () => act(args({ ...over, approve: true }), f.amp, noShow),
      Error,
      why,
    );
    assertEquals(f.calls, [], JSON.stringify(over));
  }
  // Days in any case, ranges and lists, and three-part zones are fine.
  for (
    const over of [
      { scheduleDays: "MON-FRI" },
      { scheduleDays: "sat,sun" },
      { scheduleDays: "fri-mon,wed" },
      { scheduleTz: "America/Argentina/Buenos_Aires" },
      { scheduleTz: "UTC" },
      { scheduleOn: "22:00", scheduleOff: "06:00" },
    ]
  ) {
    const f = fake();
    await act(args({ ...SET, ...over }), f.amp, noShow);
    assertEquals(f.calls.length, 1, JSON.stringify(over));
  }
});

Deno.test("a box that doesn't exist, or a schedule change amp refuses, fails naming it, after what was done", async () => {
  const f = fake();
  await assertRejects(
    () =>
      act(
        args({ ...SET, schedule: "CANARY_NAMESPACE/NO_SUCH", approve: true }),
        f.amp,
        noShow,
      ),
    Error,
    "amp boxes show failed: no such box",
  );
  assertFalse(f.calls.some((c) => c[1] === "schedule"));
  const g = fake({ scheduleFails: true });
  await assertRejects(
    () => act(args({ ...SET, stop: B2, approve: true }), g.amp, noShow),
    Error,
    `amp boxes schedule failed: Error: invalid time zone (done before it: Stopped ${B2}`,
  );
});

Deno.test("Q314-CRED c: reading and the schedule change get only PATH, HOME and XDG; deploy, exec and stop keep the whole environment", () => {
  const from = {
    PATH: "/bin",
    HOME: "/h",
    XDG_CONFIG_HOME: "/h/.config",
    AMP_API_KEY: "canary-314",
    SSH_AUTH_SOCK: "/tmp/agent",
    GIT_ASKPASS: "x",
  };
  for (const cmd of ["list", "show", "deployments", "schedule"]) {
    assertEquals(
      ampEnvFor(["boxes", cmd, B1], from),
      { PATH: "/bin", HOME: "/h", XDG_CONFIG_HOME: "/h/.config" },
      cmd,
    );
  }
  for (const cmd of ["deploy", "exec", "stop"]) {
    assertEquals(ampEnvFor(["boxes", cmd, B1], from), null, cmd);
  }
  assert(ampEnvFor(["boxes", "list"], {}) !== null);
  // The real amp gets exactly that: a cleared environment for a narrow call,
  // the caller's whole environment otherwise.
  const narrow = ampCommandOptions(["boxes", "show", B1], undefined, from);
  assertEquals([narrow.clearEnv, narrow.env], [true, {
    PATH: "/bin",
    HOME: "/h",
    XDG_CONFIG_HOME: "/h/.config",
  }]);
  assertEquals(narrow.args, ["boxes", "show", B1]);
  const whole = ampCommandOptions(["boxes", "deploy", B1], { cwd: "/c" }, from);
  assertEquals([whole.clearEnv, whole.env, whole.cwd], [
    undefined,
    undefined,
    "/c",
  ]);
});

Deno.test("a schedule change amp says it made but the read-back contradicts is not confirmed", async () => {
  const f = fake({ scheduleNoop: true });
  const set = await act(args({ ...SET, approve: true }), f.amp, noShow);
  assertEquals(set, [
    `Ran amp boxes schedule for ${B1} (08:00-18:00 mon-fri Europe/London), but it is not confirmed: before none; read back none`,
  ]);
  const g = fake({ scheduleNoop: true });
  g.boxes[1].schedule = SOME_SCHEDULE;
  const clear = await act(
    args({ schedule: B2, scheduleClear: true, approve: true }),
    g.amp,
    noShow,
  );
  assertEquals(clear, [
    `Ran amp boxes schedule for ${B2} (none), but it is not confirmed: before schedule unreadable; read back schedule unreadable`,
  ]);
});

Deno.test("a read-back that fails after amp made the change says the change was made", async () => {
  const f = fake({ showFailsAfter: true });
  await assertRejects(
    () => act(args({ ...SET, approve: true }), f.amp, noShow),
    Error,
    `amp boxes show failed: Error: 502 (done before it: Ran amp boxes schedule for ${B1} (08:00-18:00 mon-fri Europe/London); amp said it was done, but it couldn't be read back)`,
  );
  assertEquals(f.boxes[0].schedule, SOME_SCHEDULE);
});

Deno.test("the real amp itself runs a narrow call with a cleared, narrow environment, and deploy with the whole one", async () => {
  const seen: [string, Deno.CommandOptions][] = [];
  const Fake = function (cmd: string, opts: Deno.CommandOptions) {
    seen.push([cmd, opts]);
    return {
      output: () =>
        Promise.resolve({
          code: 0,
          stdout: new TextEncoder().encode("[]"),
          stderr: new Uint8Array(),
        }),
    };
  };
  const was = ampEnvSource.read;
  ampEnvSource.read = () => ({
    PATH: "/bin",
    HOME: "/h",
    AMP_API_KEY: "canary-314",
  });
  const deno = Deno as unknown as { Command: unknown };
  const real = deno.Command;
  deno.Command = Fake;
  try {
    await realAmp(["boxes", "show", B1]);
    await realAmp(["boxes", "deploy", B1], { cwd: "/c" });
  } finally {
    deno.Command = real;
    ampEnvSource.read = was;
  }
  assertEquals(seen.map(([cmd, o]) => [cmd, o.args, o.clearEnv, o.env]), [
    ["amp", ["boxes", "show", B1], true, { PATH: "/bin", HOME: "/h" }],
    ["amp", ["boxes", "deploy", B1], undefined, undefined],
  ]);
  assertEquals(seen[1][1].cwd, "/c");
});

Deno.test("re-setting a box that already has a schedule is confirmed when it reads back as a schedule", async () => {
  const f = fake();
  f.boxes[0].schedule = SOME_SCHEDULE;
  const actions = await act(args({ ...SET, approve: true }), f.amp, noShow);
  assertEquals(actions, [
    `Set ${B1}'s schedule to 08:00-18:00 mon-fri Europe/London: before schedule unreadable; read back schedule unreadable`,
  ]);
});

Deno.test("a clear without approve only reads the box and changes nothing", async () => {
  const f = fake();
  f.boxes[0].schedule = SOME_SCHEDULE;
  const preview = await act(
    args({ schedule: B1, scheduleClear: true }),
    f.amp,
    noShow,
  );
  assertEquals(f.calls, [["boxes", "show", B1]]);
  assertEquals(preview, [
    `Would set ${B1}'s schedule to none (now schedule unreadable); nothing changed. Run again with approve: true to change it`,
  ]);
  assertEquals(f.boxes[0].schedule, SOME_SCHEDULE);
});
