import { describe, expect, it } from "vitest";
import { err, ok, type Result } from "neverthrow";
import { CodingIdentifier } from "../src/prebuilt/index.js";
import { RedactedDisclosure, UNIQUE, vv, type VVInfer, type VvSchema } from "@untrust/vv/zod";
import { ValidationError, ValidatedString } from "../src/zod/ValidatedValue.js";

class SecretText extends ValidatedString<RedactedDisclosure> {
  constructor(value: string) { super(value, 1, 80, new RedactedDisclosure()); }
  protected normalizeOrError(value: string): Result<string, ValidationError> { return value.length > 0 ? ok(value) : err(new ValidationError(value, "secret input rejected")); }
  protected validityDescription(): string { return "secret"; }
}

const Base = vv.object({ name: CodingIdentifier, children: vv.array(CodingIdentifier, { min: 0, max: 3 }, UNIQUE) });
const raw = { name: "Root", children: ["Child"] };
const Domain = vv.object({ item: Base });
const Stored = vv.augment(Domain, { targets: [".item"], fields: { origin: vv.enum(["scan", "ai", "user"]) } });

describe("regression and adversarial safety (Batch I)", () => {
  it("I01 retains representative existing parsing behavior", () => {
    expect(Base.parse(raw).name).toBeInstanceOf(CodingIdentifier);
    expect(Base.safeParse({ name: "Root", children: ["Child", "Child"] }).success).toBe(false);
  });
  it("I02 keeps redacted values private in serialization and parser messages", () => {
    const Secret = vv.val(SecretText);
    const parsed = Secret.parse("private phrase");
    expect(JSON.stringify(parsed)).toBe('"****"');
    expect(String(parsed)).toBe("****");
    const result = Secret.safeParse("");
    expect(result.success).toBe(false);
    if (!result.success) expect(JSON.stringify(result.error)).not.toContain("private phrase");
  });
  it("I03 limits JSONEXPOSED behavior to designated fields", () => {
    const Secret = vv.val(SecretText);
    const Domain = vv.object({ hidden: Secret, exposed: vv.JSONEXPOSED(Secret) });
    const parsed = Domain.parse({ hidden: "private", exposed: "public" });
    expect(JSON.stringify(parsed)).toBe('{"hidden":"****","exposed":"public"}');
  });
  it("I04 unaugmented values have no proof properties in JSON or own keys", () => {
    const parsed = Base.parse(raw);
    expect(Object.keys(parsed)).toEqual(["name", "children"]);
    expect(Reflect.ownKeys(parsed)).toEqual(["name", "children"]);
    expect(JSON.stringify(parsed)).not.toContain("origin");
  });
  it("I05 exposes the new API through the public package entrypoint", () => {
    const schema = vv.object({ member: vv.object({ name: CodingIdentifier }) });
    const stored = vv.augment(schema, { targets: [".member"], fields: { origin: vv.enum(["scan", "ai", "user"]) } });
    expect(typeof vv.invariant).toBe("function");
    expect(typeof vv.invariantKey).toBe("function");
    expect(typeof stored.projectOriginal).toBe("function");
  });
  it("I06 accepts parsed and successful safeParse outputs at their inferred types", () => {
    const parsed: VVInfer<typeof Base> = Base.parse(raw);
    const result = Base.safeParse(raw);
    expect(result.success).toBe(true);
    if (result.success) {
      const safeParsed: VVInfer<typeof Base> = result.data;
      expect(safeParsed.name).toBeInstanceOf(CodingIdentifier);
    }
    expect(parsed.children).toHaveLength(1);
  });
  it("I07 augmentation leaves the base schema unchanged", () => {
    expect(Base.safeParse(raw).success).toBe(true);
    expect(Stored.safeParse({ item: { ...raw, origin: "scan" } }).success).toBe(true);
    expect(Base.safeParse({ ...raw, extra: true }).success).toBe(false);
  });
  it("I08 a failed stored parse does not affect later parses or projection", () => {
    expect(Stored.safeParse({ item: raw }).success).toBe(false);
    expect(Base.parse(raw).name).toBeInstanceOf(CodingIdentifier);
    const snapshot = Stored.parse({ item: { ...raw, origin: "scan" } });
    expect(Stored.projectOriginal(snapshot)).toEqual(Domain.parse({ item: raw }));
  });
  it("I09 predicates cannot mutate validated nested structures", () => {
    const guarded = vv.refine(Base, value => {
      Reflect.apply(Array.prototype.push, value.children, ["Injected"]);
      return true;
    }, "inspect");
    const parsed = guarded.parse(raw);
    expect(parsed.children).toEqual([expect.any(CodingIdentifier)]);
  });
  it("I10 never exposes private schema representation through public keys", () => {
    const parsed = Base.parse(raw);
    expect(Reflect.ownKeys(parsed)).toEqual(["name", "children"]);
    expect(JSON.stringify(parsed)).toBe('{"name":"Root","children":["Child"]}');
  });
  it("I11 handles null-prototype records and hostile JSON keys safely", () => {
    const nullPrototype = Object.create(null) as Record<string, unknown>;
    nullPrototype.name = "Root";
    nullPrototype.children = ["Child"];
    expect(Base.safeParse(nullPrototype).success).toBe(true);
    const hostile: unknown = JSON.parse('{"name":"Root","children":["Child"],"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}}}');
    expect(Base.safeParse(hostile).success).toBe(false);
    expect(Reflect.get(Object.prototype, "polluted")).toBeUndefined();
  });
  it("I14 compiles recursive integration types without widening to any", () => {
    interface Tree { readonly name: CodingIdentifier; readonly children: readonly Tree[] }
    let Recursive: VvSchema<Tree, unknown>;
    Recursive = vv.lazy(() => vv.object({ name: CodingIdentifier, children: vv.array(Recursive, { min: 0, max: 5 }, UNIQUE) }));
    const parsed: VVInfer<typeof Recursive> = Recursive.parse({ name: "Root", children: [] });
    expect(parsed.children).toHaveLength(0);
  });
});

function regressionTypeAssertions(): void {
  const schema = vv.object({ value: vv.enum(["one", "two"]) });
  const parsed: VVInfer<typeof schema> = schema.parse({ value: "one" });
  const result = schema.safeParse({ value: "two" });
  if (result.success) {
    const safeData: VVInfer<typeof schema> = result.data;
    void safeData;
  }
  // @ts-expect-error invalid parsed output is not a member of the inferred domain type
  const invalid: VVInfer<typeof schema> = { value: "three" };
  void [parsed, invalid];
}
void regressionTypeAssertions;

