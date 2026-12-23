/**
 * Checks across the repo's workflow files. swamp only loads a workflow whose
 * file is named workflow-*.yaml and that has an id. It skips any other file
 * without a word, so `swamp workflow validate` and `workflow run` would not
 * see it.
 *
 * Run with: make test
 */
import { assert, assertEquals, assertMatch } from "jsr:@std/assert@1";
import { parse } from "jsr:@std/yaml@1";

const dir = new URL("../../workflows/", import.meta.url);
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

Deno.test("every workflow has its own UUID id", async () => {
  const ids: string[] = [];
  for await (const entry of Deno.readDir(dir)) {
    if (!entry.name.endsWith(".yaml")) continue;
    assertMatch(
      entry.name,
      /^workflow-/,
      `${entry.name} is not workflow-*.yaml`,
    );
    const wf = parse(await Deno.readTextFile(new URL(entry.name, dir))) as {
      id?: string;
    };
    assert(wf.id, `${entry.name} has no id`);
    assertMatch(wf.id, uuid, `${entry.name} id is not a UUID`);
    ids.push(wf.id);
  }
  assert(ids.length > 0, "no workflows found");
  assertEquals(new Set(ids).size, ids.length, "two workflows share an id");
});

Deno.test("#314 AC5: the schedules recipe runs run with no inputs and shows each box's schedule, or the agreed empty answer", () => {
  const text = Deno.readTextFileSync(
    new URL("workflow-amp-box-schedules-recipe.yaml", dir),
  );
  const wf = parse(text) as {
    tags: Record<string, string>;
    jobs: { steps: { task: Record<string, unknown> }[] }[];
  };
  const recipe = JSON.parse(wf.tags.puddlerouterRecipe);
  const steps = wf.jobs.flatMap((j) => j.steps);
  assertEquals(steps.length, 1);
  // No inputs: run only reads, so it changes nothing (AC4).
  assertEquals(steps[0].task, {
    type: "model_method",
    modelIdOrName: "amp-box-model",
    methodName: "run",
    inputs: {},
  });
  assertEquals(recipe.inputs, {});
  assertEquals(recipe.dataName, "result");
  assertEquals(recipe.each, { path: "items", line: "{box}: {schedule}" });
  const spec = JSON.parse(
    Deno.readTextFileSync(
      new URL(
        "../../spec/requests/0d35eca4-3f37-4f7e-9a8f-3bb5f92befc1/outcome-spec.v1.json",
        import.meta.url,
      ),
    ),
  ).specification;
  assertEquals(recipe.empty, spec.recipe.whenEmpty);
  const p = new RegExp(recipe.pattern, "i");
  for (const ok of [spec.recipe.examples[0].phrase, "Amp box schedules?"]) {
    assert(p.test(ok), ok);
  }
  for (
    const bad of [
      "amp box schedules for x",
      "clear amp box schedules",
      "amp box schedule",
      "set amp box schedules",
    ]
  ) {
    assertEquals(p.test(bad), false, bad);
  }
});
