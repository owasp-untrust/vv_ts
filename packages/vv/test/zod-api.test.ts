import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ALLOWDUPS, CodingIdentifier, deepEqualVV, isVvZodSchema, JsonMap, UNIQUE, vv, vv_CodingIdentifier, vv_ClassDetails } from "../src/zod/index.js";

describe("Zod VV API", () => {
  it("marks VV-created Zod schemas across composition and rejects raw Zod schemas", () => {
    const composed = vv.object({ name: CodingIdentifier }).optional();
    expect(isVvZodSchema(composed)).toBe(true);
    expect(isVvZodSchema(vv.array(CodingIdentifier, { min: 0, max: 5 }, ALLOWDUPS))).toBe(true);
    expect(isVvZodSchema(vv.union([vv.enum(["small", "large"]), CodingIdentifier]))).toBe(true);
    expect(isVvZodSchema(vv.lazy(() => vv.boolean()))).toBe(true);
    expect(isVvZodSchema(z.object({ name: z.string() }))).toBe(false);
  });

  it("exposes relaxation and parsing operations without Zod constraint methods", () => {
    const schema = vv.object({ name: CodingIdentifier });
    expect(schema.optional().safeParse(undefined).success).toBe(true);
    expect("refine" in schema).toBe(false);
    expect("strict" in schema).toBe(false);
  });

  it("constructs only validated objects and defaults JSON disclosure to redacted", () => {
    const invalid = CodingIdentifier.tryParse("not valid!");
    expect(invalid).toMatchObject({ success: false, value: "not valid!" });
    const parsed = vv_CodingIdentifier.parse(" CustomerName ");
    expect(parsed.exposeUnchecked()).toBe("CustomerName");
    expect(String(parsed)).toBe("****");
    expect(JSON.stringify(parsed)).toBe('"****"');
  });

  it("makes raw JSON disclosure explicit without changing string disclosure", () => {
    const schema = vv.object({ hidden: vv_CodingIdentifier, shown: vv.JSONEXPOSED(vv_CodingIdentifier) });
    const value = schema.parse({ hidden: "Customer", shown: "Customer" });
    expect(String(value.shown)).toBe("****");
    expect(value.shown.exposeUnchecked()).toBe("Customer");
    expect(JSON.stringify(value)).toBe('{"hidden":"****","shown":"Customer"}');
  });

  it("enforces array bounds and uniqueness over normalized VV values and structures", () => {
    const identifiers = vv.array(vv_CodingIdentifier, { min: 1, max: 2 }, UNIQUE);
    expect(identifiers.safeParse(["Name", " Name "]).success).toBe(false);
    expect(identifiers.safeParse([]).success).toBe(false);
    const objects = vv.array(vv.object({ a: CodingIdentifier, b: CodingIdentifier }), { min: 0, max: 3 }, UNIQUE);
    expect(objects.safeParse([{ a: "x", b: "y" }, { b: "y", a: "x" }]).success).toBe(false);
    expect(vv.array(vv_CodingIdentifier, { min: 0, max: 1 }, ALLOWDUPS).parse([])).toEqual([]);
    expect(() => vv.array(vv_CodingIdentifier, { min: 2, max: 1 }, UNIQUE)).toThrow("Invalid array bounds");
  });

  it("builds JsonMap with canonical validated keys and rejects collisions", () => {
    const schema = vv.recordMap(CodingIdentifier, CodingIdentifier, { min: 0, max: 100 });
    const parsed = schema.parse({ First: "one", Second: "two" });
    expect(parsed).toBeInstanceOf(JsonMap);
    expect(parsed.size).toBe(2);
    expect(JSON.stringify(parsed)).toBe('{"First":"one","Second":"two"}');
    const duplicate = schema.safeParse({ Name: "one", " Name ": "two" });
    expect(duplicate.success).toBe(false);
    if (!duplicate.success) expect(duplicate.error.issues.some(issue => issue.path[0] === " Name ")).toBe(true);
  });

  it("compares authenticated VV objects, maps, and cyclic plain objects structurally", () => {
    const a = vv_CodingIdentifier.parse("Name"); const b = vv_CodingIdentifier.parse(" Name ");
    expect(deepEqualVV(a, b)).toBe(true);
    const left = new JsonMap<typeof a, unknown>().set(a, { nested: [a] });
    const right = new JsonMap<typeof b, unknown>().set(b, { nested: [b] });
    expect(deepEqualVV(left, right)).toBe(true);
    const cyclicLeft: { self?: unknown } = {}; cyclicLeft.self = cyclicLeft;
    const cyclicRight: { self?: unknown } = {}; cyclicRight.self = cyclicRight;
    expect(deepEqualVV(cyclicLeft, cyclicRight)).toBe(true);
  });

  it("keeps the complete class-diagram model as validated objects", () => {
    const result = vv_ClassDetails.parse({ name: "Customer", methods: [], relations: [], isPartial: false });
    expect(result.name).toBeInstanceOf(CodingIdentifier);
    expect(JSON.stringify(result)).toContain('"name":"****"');
  });
});
