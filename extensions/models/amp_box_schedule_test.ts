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
/** A schedule in a shape Amp's documentation doesn't describe. */
const SOME_SCHEDULE = { canary: "a populated schedule, shape unknown" };

/**
 * A schedule in the shape Amp's Box documentation gives for `amp boxes show`
 * and `list`: start, stop, timeZone, days, nextStart and nextStop (ADR 0006).
 */
const documented = (
  start: string,
  stop: string,
  timeZone: string,
  days: unknown = null,
) => ({
  start,
  stop,
  timeZone,
  days,
  nextStart: "2026-12-29T08:00:00.000Z",
  nextStop: "2026-12-29T18:00:00.000Z",
});
const WEEKDAYS_9_TO_6 = documented("09:00", "18:00", "Europe/London", [
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
]);

/**
 * Stand-in (e). `boxes schedule` sets the box's schedule, in the documented
 * shape, to the times, days and zone it was given, or null with --clear, so a
 * read-back sees the change. `daysAsList` answers days as a list of weekdays
 * instead of the text given; `scheduleOdd` answers in an undocumented shape.
 */
function fake(
  opts: {
    scheduleFails?: boolean;
    /** `boxes schedule` exits 0 but changes nothing. */
    scheduleNoop?: boolean;
    /** `boxes show` fails once a schedule call has run. */
    showFailsAfter?: boolean;
    daysAsList?: string[];
    scheduleOdd?: boolean;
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
      const flag = (name: string) => {
        const i = args.indexOf(name);
        return i < 0 ? null : args[i + 1];
      };
      if (!opts.scheduleNoop) {
        box.schedule = args.includes("--clear")
          ? null
          : opts.scheduleOdd
          ? SOME_SCHEDULE
          : documented(
            flag("--on")!,
            flag("--off")!,
            flag("--tz")!,
            opts.daysAsList ?? flag("--days"),
          );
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

Deno.test("AC1: the listing shows each box's schedule, its start and stop times, days and time zone, or none", async () => {
  const f = fake();
  let items = await run(args(), {}, f.amp);
  assertEquals(items.map((i) => [i.box, i.schedule]), [
    [B1, "none"],
    [B2, "none"],
    ["CANARY_NAMESPACE/CANARY_NAME_3", "none"],
    ["CANARY_NAMESPACE/CANARY_NAME_4", "none"],
  ]);
  // A schedule in the documented shape is shown: times, days and zone.
  f.boxes[0].schedule = WEEKDAYS_9_TO_6;
  f.boxes[1].schedule = documented("22:00", "06:00", "America/New_York");
  items = await run(args(), {}, f.amp);
  assertEquals(items.map((i) => i.schedule).slice(0, 2), [
    "09:00-18:00 mon-fri Europe/London",
    "22:00-06:00 daily America/New_York",
  ]);
  // Its cost is still unknown, and left out of the total (ADR 0006).
  assertEquals(items[0].projectedText, "unknown");
  assertStringIncludes(total(items).totalText, "not counting 2 boxes");
  // A populated schedule in any other shape is never "none", nor a guess.
  f.boxes[0].schedule = SOME_SCHEDULE;
  items = await run(args(), {}, f.amp);
  assertEquals(items[0].schedule, "schedule unreadable");
  // A box without the field isn't in the sampled shape: never "none".
  assertEquals(scheduleText(undefined), "schedule unreadable");
  // (box 3 runs; box 2 was stopped by hand.)
  delete f.boxes[2].schedule;
  items = await run(args(), {}, f.amp);
  assertEquals(items[2].schedule, "schedule unreadable");
  assertEquals(items[2].projectedText, "unknown");
  assertEquals(scheduleText({}), "schedule unreadable");
});

Deno.test("AC1: days read as text or as a list of weekdays, and one bad part makes the schedule unreadable, never a guess", () => {
  const at = (days: unknown) =>
    scheduleText(documented("08:00", "18:00", "Europe/London", days));
  assertEquals(at("mon-fri"), "08:00-18:00 mon-fri Europe/London");
  assertEquals(at("SAT,SUN"), "08:00-18:00 sat,sun Europe/London");
  assertEquals(at(["sat", "sun"]), "08:00-18:00 sat,sun Europe/London");
  // fri-mon wraps past Sunday; days are shown in week order.
  assertEquals(at("fri-mon,wed"), "08:00-18:00 mon,wed,fri-sun Europe/London");
  assertEquals(at(["wed", "mon", "tue"]), "08:00-18:00 mon-wed Europe/London");
  for (const every of [null, undefined, "mon-sun", ["mon", "tue-sun"]]) {
    assertEquals(at(every), "08:00-18:00 daily Europe/London", String(every));
  }
  // Seconds of :00 are dropped; anything else isn't a time it can show.
  assertEquals(
    scheduleText(documented("08:00:00", "18:30:00", "UTC")),
    "08:00-18:30 daily UTC",
  );
  const unreadable = [
    documented("8:00", "18:00", "UTC"),
    documented("08:00", "24:00", "UTC"),
    documented("08:00", "18:00:30", "UTC"),
    documented("08:00", "18:00", "Mars/Olympus Mons"),
    documented("08:00", "18:00", "UTC", "weekdays"),
    documented("08:00", "18:00", "UTC", [1, 2, 3]),
    documented("08:00", "18:00", "UTC", ["mon", "funday"]),
    documented("08:00", "18:00", "UTC", [["mon"]]),
    { start: "08:00", stop: "18:00" },
    { stop: "18:00", timeZone: "UTC" },
    { start: 800, stop: 1800, timeZone: "UTC" },
    "08:00-18:00 UTC",
    [],
  ];
  for (const s of unreadable) {
    assertEquals(scheduleText(s), "schedule unreadable", JSON.stringify(s));
  }
});

Deno.test("#314 L1: a schedule with any key Amp doesn't document is unreadable, never shown as active", () => {
  // Only start, stop, timeZone, days, nextStart and nextStop are documented.
  assertEquals(
    scheduleText(documented("08:00", "18:00", "UTC")),
    "08:00-18:00 daily UTC",
  );
  for (
    const extra of [
      { enabled: false },
      { paused: true },
      { Start: "09:00" },
      { awakeUntil: null },
    ]
  ) {
    assertEquals(
      scheduleText({ ...documented("08:00", "18:00", "UTC"), ...extra }),
      "schedule unreadable",
      JSON.stringify(extra),
    );
  }
});

Deno.test("#314 L2: an empty days list or empty days text is unreadable, not taken as every day", () => {
  for (const days of [[], ""]) {
    assertEquals(
      scheduleText(documented("08:00", "18:00", "UTC", days)),
      "schedule unreadable",
      JSON.stringify(days),
    );
  }
  // No days at all, or null, is every day, as `--days` left out is.
  const every = documented("08:00", "18:00", "UTC");
  assertEquals(scheduleText(every), "08:00-18:00 daily UTC");
  const { days: _, ...missing } = every;
  assertEquals(scheduleText(missing), "08:00-18:00 daily UTC");
});

Deno.test("#314 L3: a zone in another case than Amp's is unreadable", () => {
  for (const zone of ["europe/london", "Europe/london", "utc"]) {
    assertEquals(
      scheduleText(documented("08:00", "18:00", zone)),
      "schedule unreadable",
      zone,
    );
  }
  assertEquals(
    scheduleText(documented("08:00", "18:00", "Europe/London")),
    "08:00-18:00 daily Europe/London",
  );
});

Deno.test('AC5: asked "amp box schedules", each box\'s line gives its schedule', async () => {
  const f = fake();
  f.boxes[0].schedule = WEEKDAYS_9_TO_6;
  const items = await run(args(), {}, f.amp);
  // The schedules recipe's line, "{box}: {schedule}", for each item.
  assertEquals(items.map((i) => `${i.box}: ${i.schedule}`), [
    `${B1}: 09:00-18:00 mon-fri Europe/London`,
    `${B2}: none`,
    "CANARY_NAMESPACE/CANARY_NAME_3: none",
    "CANARY_NAMESPACE/CANARY_NAME_4: none",
  ]);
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
    `Set ${B1}'s schedule to 08:00-18:00 mon-fri Europe/London: before none; read back 08:00-18:00 mon-fri Europe/London`,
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
  assertEquals(daily, [
    `Set ${B1}'s schedule to 08:00-18:00 daily Europe/London: before none; read back 08:00-18:00 daily Europe/London`,
  ]);
  // amp may give the days back as a list: the same days are confirmed.
  const h = fake({ daysAsList: ["mon", "wed", "fri", "sat", "sun"] });
  const listed = await act(
    args({ ...SET, scheduleDays: "fri-mon,wed", approve: true }),
    h.amp,
    noShow,
  );
  assertEquals(listed, [
    `Set ${B1}'s schedule to 08:00-18:00 mon,wed,fri-sun Europe/London: before none; read back 08:00-18:00 mon,wed,fri-sun Europe/London`,
  ]);
});

Deno.test("AC2: a set whose read-back shows other times or days, or a shape it can't read, is not confirmed", async () => {
  const f = fake({ daysAsList: ["mon", "tue"] });
  assertEquals(await act(args({ ...SET, approve: true }), f.amp, noShow), [
    `Ran amp boxes schedule for ${B1} (08:00-18:00 mon-fri Europe/London), but it is not confirmed: before none; read back 08:00-18:00 mon,tue Europe/London`,
  ]);
  const g = fake({ scheduleOdd: true });
  assertEquals(await act(args({ ...SET, approve: true }), g.amp, noShow), [
    `Ran amp boxes schedule for ${B1} (08:00-18:00 mon-fri Europe/London), but it is not confirmed: before none; read back schedule unreadable`,
  ]);
});

Deno.test("AC3: clearing a named box's schedule, approved, leaves it with none, read back", async () => {
  const f = fake();
  f.boxes[1].schedule = WEEKDAYS_9_TO_6;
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
    `Set ${B2}'s schedule to none: before 09:00-18:00 mon-fri Europe/London; read back none`,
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
  g.boxes[1].schedule = WEEKDAYS_9_TO_6;
  const clear = await act(
    args({ schedule: B2, scheduleClear: true, approve: true }),
    g.amp,
    noShow,
  );
  assertEquals(clear, [
    `Ran amp boxes schedule for ${B2} (none), but it is not confirmed: before 09:00-18:00 mon-fri Europe/London; read back 09:00-18:00 mon-fri Europe/London`,
  ]);
});

Deno.test("a read-back that fails after amp made the change says the change was made", async () => {
  const f = fake({ showFailsAfter: true });
  await assertRejects(
    () => act(args({ ...SET, approve: true }), f.amp, noShow),
    Error,
    `amp boxes show failed: Error: 502 (done before it: Ran amp boxes schedule for ${B1} (08:00-18:00 mon-fri Europe/London); amp said it was done, but it couldn't be read back)`,
  );
  assertEquals(
    f.boxes[0].schedule,
    documented("08:00", "18:00", "Europe/London", "mon-fri"),
  );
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

Deno.test("re-setting a box that already has a schedule shows the old one before and the new one read back", async () => {
  const f = fake();
  f.boxes[0].schedule = WEEKDAYS_9_TO_6;
  const actions = await act(args({ ...SET, approve: true }), f.amp, noShow);
  assertEquals(actions, [
    `Set ${B1}'s schedule to 08:00-18:00 mon-fri Europe/London: before 09:00-18:00 mon-fri Europe/London; read back 08:00-18:00 mon-fri Europe/London`,
  ]);
});

Deno.test("a clear without approve only reads the box and changes nothing", async () => {
  const f = fake();
  f.boxes[0].schedule = WEEKDAYS_9_TO_6;
  const preview = await act(
    args({ schedule: B1, scheduleClear: true }),
    f.amp,
    noShow,
  );
  assertEquals(f.calls, [["boxes", "show", B1]]);
  assertEquals(preview, [
    `Would set ${B1}'s schedule to none (now 09:00-18:00 mon-fri Europe/London); nothing changed. Run again with approve: true to change it`,
  ]);
  assertEquals(f.boxes[0].schedule, WEEKDAYS_9_TO_6);
});
