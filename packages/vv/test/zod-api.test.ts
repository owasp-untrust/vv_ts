import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ALLOWDUPS, CandidateValue, CodingIdentifier, deepEqualVV, isVvZodSchema, JsonMap, RedactedDisclosure, UNIQUE, ValidatedString, ValidationResult, vv, vv_CodingIdentifier, vv_ClassDetails } from "../src/zod/index.js";

interface RegisteredUsername {
  readonly username: string;
}

class UsernameCandidate extends CandidateValue<string, RegisteredUsername> {
  private constructor(username: string) {
    super(username, (validatedUsername: string): RegisteredUsername => Object.freeze({ username: validatedUsername }));
  }

  static tryParse(input: string): ValidationResult<UsernameCandidate, string> {
    if (!/^[a-z][a-z0-9]{2,20}$/u.test(input)) {
      return ValidationResult.failure(input, ["Username syntax is invalid."]);
    }
    return ValidationResult.success(new UsernameCandidate(input));
  }
}

class SecretText extends ValidatedString<RedactedDisclosure> {
  constructor(value: string) { super(value, 1, 100, new RedactedDisclosure()); }

  protected normalizeOrUndefine(value: string): string | undefined {
    const normalized: string = value.trim();
    return normalized.length > 0 ? normalized : undefined;
  }

  protected validityDescription(): string { return "Secret text cannot be empty."; }
}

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

  it("checks relationships between validated object fields through the VV facade", () => {
    const schema = vv.refine(vv.object({ first: vv.enum(["one", "two"]), second: vv.enum(["one", "two"]) }),
      value => value.first !== value.second, "Names must differ.");
    expect(schema.safeParse({ first: "one", second: "two" }).success).toBe(true);
    expect(schema.safeParse({ first: "one", second: "one" }).success).toBe(false);
    expect(isVvZodSchema(schema)).toBe(true);
  });

  it("keeps syntax-validated candidates separate until cross-validation mints the final value", async () => {
    const usernameSchema = vv.candidate(UsernameCandidate);
    const parsedCandidate = usernameSchema.safeParse("alice");
    expect(parsedCandidate.success).toBe(true);
    if (!parsedCandidate.success) return;

    expect("exposeUnchecked" in parsedCandidate.data).toBe(false);
    expect(parsedCandidate.data.crossValidate((username: string) =>
      username === "alice" ? { message: "The username is already registered." } : null
    )).toMatchObject({ success: false, error: { issues: [{ message: "The username is already registered." }] } });

    const accepted = await parsedCandidate.data.crossValidateAsync(async (username: string) =>
      username === "alice" ? null : { message: "The username could not be verified." }
    );
    expect(accepted).toEqual({ success: true, data: { username: "alice" } });
  });

  it("validates structured values and exposes wrappers at an explicit boundary", () => {
    const pair = vv.guard((candidate: unknown): candidate is readonly [number, number] =>
      Array.isArray(candidate) && candidate.length === 2 && candidate.every(item => typeof item === "number"), "Expected a pair.");
    expect(pair.safeParse([1, 2]).success).toBe(true);
    expect(pair.safeParse([1, "two"]).success).toBe(false);
    expect(vv.expose(vv.val(CodingIdentifier)).parse("Example")).toBe("Example");
  });

  it("keeps public coding identifiers public in strings and JSON", () => {
    const invalid = CodingIdentifier.tryParse("not valid!");
    expect(invalid).toMatchObject({ success: false, value: "not valid!" });
    const parsed = vv_CodingIdentifier.parse(" CustomerName ");
    expect(parsed.exposeUnchecked()).toBe("CustomerName");
    expect(String(parsed)).toBe("CustomerName");
    expect(JSON.stringify(parsed)).toBe('"CustomerName"');
  });

  it("makes raw JSON exposure explicit without changing a value's disclosure", () => {
    const secretText = vv.val(SecretText);
    const schema = vv.object({ hidden: secretText, shown: vv.JSONEXPOSED(secretText) });
    const value = schema.parse({ hidden: "Customer", shown: "Customer" });
    expect(String(value.hidden)).toBe("****");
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
    expect(JSON.stringify(result)).toContain('"name":"Customer"');
  });
});
