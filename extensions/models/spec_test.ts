/**
 * The agreed specification for version 2 (Capture request
 * 0d35eca4-3f37-4f7e-9a8f-3bb5f92befc1, #314, version 1). The copy in
 * spec/requests/ is the custodian's spec view with one field changed:
 * `request.currentProcess` named real Boxes, so it is replaced by a note.
 * The hash covers only `.specification`: its canonical JSON (keys sorted, no
 * whitespace) without version and changeSummary must equal the agreement's
 * specHash.
 *
 * @module
 */
import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1.0.19";

const AGREED =
  "1f987aa772fbd1c49898b5a903eca284bb8ae3916874948fd58bafb6b9f088a1";

function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${
      Object.keys(o).sort().map((k) =>
        `${JSON.stringify(k)}:${canonical(o[k])}`
      ).join(",")
    }}`;
  }
  return JSON.stringify(v);
}

Deno.test("the #314 spec copy is the agreed version 1, with only the process notes redacted", async () => {
  const envelope = JSON.parse(
    await Deno.readTextFile(
      new URL(
        "../../spec/requests/0d35eca4-3f37-4f7e-9a8f-3bb5f92befc1/outcome-spec.v1.json",
        import.meta.url,
      ),
    ),
  );
  assertEquals(envelope.request.id, "0d35eca4-3f37-4f7e-9a8f-3bb5f92befc1");
  assertEquals(envelope.agreement.specHash, AGREED);
  assertStringIncludes(
    envelope.request.currentProcess,
    "Redacted in this copy",
  );
  const spec = envelope.specification;
  assertEquals(spec.version, 1);
  delete spec.version;
  delete spec.changeSummary;
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(canonical(spec)),
  );
  assertEquals(
    Array.from(new Uint8Array(digest), (x) => x.toString(16).padStart(2, "0"))
      .join(""),
    AGREED,
  );
});
