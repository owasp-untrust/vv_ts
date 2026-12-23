import { describe, expect, it } from "vitest";
import { CodingIdentifier } from "../src/prebuilt/index.js";
import { ALLOWDUPS, RedactedDisclosure, UNIQUE, vv, type VVInfer, type VvSchema } from "../src/zod/index.js";
import { err, ok, type Result } from "neverthrow";
import { ValidationError, ValidatedString } from "../src/zod/ValidatedValue.js";

const A_ID = Symbol("A");
const B_ID = Symbol("B");
const NAME_KEY = Symbol("name");
const SHAPE_KEY = Symbol("shape");
const WHOLE_ID = Symbol("whole");
const Origin = vv.enum(["scan", "ai", "user"]);
const Base = vv.object({ name: CodingIdentifier, alias: vv.optional(CodingIdentifier), mode: vv.enum(["normal", "alias"]), nested: vv.object({ tag: vv.enum(["x", "y"]) }) });
const AliasSchema = vv.refine(Base, value => value.mode === "alias" || value.alias === undefined, "alias state");
function storedRoot<Schema extends VvSchema<unknown, any, any>, Fields extends Record<string, VvSchema<unknown, any, any>>>(schema: Schema, fields: Fields) {
  return vv.augment(vv.object({ value: schema }), { targets: [".value"], fields });
}
const StoredAlias = storedRoot(AliasSchema, { origin: Origin });
const goodAlias = { name: "Allowed", mode: "alias", alias: "Other", nested: { tag: "x" } };
const badAlias = { name: "Allowed", mode: "normal", alias: "Other", nested: { tag: "x" } };

class SecretText extends ValidatedString<RedactedDisclosure> {
  constructor(value: string) { super(value, 1, 100, new RedactedDisclosure()); }
  protected normalizeOrError(value: string): Result<string, ValidationError> { return value.length > 0 ? ok(value) : err(new ValidationError(value, "empty")); }
  protected validityDescription(): string { return "secret"; }
}

describe("original invariants under augmentation (Batch F)", () => {
  it("F01 exact-key original predicate accepts the projected shape", () => {
    const Exact = vv.refine(Base, value => Object.keys(value).sort().join(",") === "alias,mode,name,nested", "exact");
    const Stored = storedRoot(Exact, { origin: Origin });
    expect(Exact.safeParse(goodAlias).success).toBe(true);
    expect(Stored.parse({ value: { ...goodAlias, origin: "scan" } })).toHaveProperty("value.origin", "scan");
  });
  it("F02 enforces the original alias rule despite valid metadata", () => {
    expect(AliasSchema.safeParse(goodAlias).success).toBe(true);
    expect(StoredAlias.safeParse({ value: { ...goodAlias, origin: "scan" } }).success).toBe(true);
    expect(AliasSchema.safeParse(badAlias).success).toBe(false);
    expect(StoredAlias.safeParse({ value: { ...badAlias, origin: "scan" } }).success).toBe(false);
  });
  it("F03 enforces accumulated named invariants", () => {
    const a = vv.invariant(A_ID, (value: VVInfer<typeof Base>) => value.mode === "alias" || value.alias === undefined, "A");
    const b = vv.invariant(B_ID, (value: VVInfer<typeof Base>) => String(value.name) === "Allowed", "B");
    const Domain = vv.refine(vv.refine(Base, a), b);
    const Stored = storedRoot(Domain, { origin: Origin });
    expect(Domain.safeParse(goodAlias).success).toBe(true);
    expect(Stored.parse({ value: { ...goodAlias, origin: "scan" } })).toHaveProperty("value.origin", "scan");
  });
  it("F04 predicates observe children without inserted metadata", () => {
    const ExactChild = vv.refine(Base, value => !Object.prototype.hasOwnProperty.call(value.nested, "origin"), "child shape");
    const Stored = storedRoot(ExactChild, { origin: Origin });
    expect(Stored.parse({ value: { ...goodAlias, origin: "scan" } }).value.nested).not.toHaveProperty("origin");
  });
  it("F05 structural nested comparisons ignore metadata differences", () => {
    const EqualChildren = vv.refine(vv.object({ left: Base, right: Base }), value => JSON.stringify(value.left.nested) === JSON.stringify(value.right.nested), "children");
    const Stored = storedRoot(EqualChildren, { origin: Origin });
    const input = { left: goodAlias, right: { ...goodAlias, name: "Other" }, origin: "scan" };
    expect(Stored.parse({ value: input })).toHaveProperty("value.origin", "scan");
  });
  it("F06 structural uniqueness uses original elements", () => {
    const Item = vv.object({ name: CodingIdentifier });
    const Unique = vv.array(Item, { min: 0, max: 5 }, UNIQUE);
    const Stored = storedRoot(Unique, { origin: Origin });
    const duplicate = [{ name: "Same", origin: "scan" }, { name: "Same", origin: "ai" }];
    expect(Unique.safeParse([{ name: "One" }, { name: "Two" }]).success).toBe(true);
    expect(Stored.parse({ value: [{ name: "One", origin: "scan" }, { name: "Two", origin: "ai" }] }).value).toHaveLength(2);
    expect(Unique.safeParse([{ name: "Same" }, { name: "Same" }]).success).toBe(false);
    expect(Stored.safeParse({ value: duplicate }).success).toBe(false);
  });
  it("F07 named selector uniqueness compares original names", () => {
    const Item = vv.object({ name: CodingIdentifier, detail: vv.literal("x") });
    const nameKey = vv.invariantKey(NAME_KEY, (value: VVInfer<typeof Item>) => value.name);
    const Unique = vv.array(Item, { min: 0, max: 5 }, UNIQUE, nameKey);
    const Stored = storedRoot(Unique, { origin: Origin });
    expect(Stored.parse({ value: [{ name: "One", detail: "x", origin: "scan" }, { name: "Two", detail: "x", origin: "ai" }] }).value).toHaveLength(2);
    expect(Stored.safeParse({ value: [{ name: "Same", detail: "x", origin: "scan" }, { name: "Same", detail: "x", origin: "ai" }] }).success).toBe(false);
  });
  it("F08 exact-key selectors receive original element shapes", () => {
    const Item = vv.object({ name: CodingIdentifier });
    const exactKey = vv.invariantKey(SHAPE_KEY, (value: VVInfer<typeof Item>) => {
      if (Object.keys(value).sort().join(",") !== "name") throw new Error("selector saw metadata");
      return value.name;
    });
    const Unique = vv.array(Item, { min: 0, max: 3 }, UNIQUE, exactKey);
    const Stored = storedRoot(Unique, { origin: Origin });
    expect(Stored.parse({ value: [{ name: "One", origin: "scan" }, { name: "Two", origin: "ai" }] }).value).toHaveLength(2);
  });
  it("F09 distinct original objects remain distinct with equal metadata", () => {
    const Item = vv.object({ name: CodingIdentifier });
    const Unique = vv.array(Item, { min: 0, max: 3 }, UNIQUE);
    const Stored = storedRoot(Unique, { origin: Origin });
    expect(Unique.parse([{ name: "One" }, { name: "Two" }])).toHaveLength(2);
    expect(Stored.parse({ value: [{ name: "One", origin: "scan" }, { name: "Two", origin: "scan" }] }).value).toHaveLength(2);
  });
  it("F10 ALLOWDUPS accepts duplicate originals with metadata differences", () => {
    const Item = vv.object({ name: CodingIdentifier });
    const Duplicates = vv.array(Item, { min: 0, max: 3 }, ALLOWDUPS);
    const Stored = storedRoot(Duplicates, { origin: Origin });
    expect(Duplicates.parse([{ name: "Same" }, { name: "Same" }])).toHaveLength(2);
    expect(Stored.parse({ value: [{ name: "Same", origin: "scan" }, { name: "Same", origin: "ai" }] }).value).toHaveLength(2);
  });
  it("F11 preserves original array bounds", () => {
    const Item = vv.object({ name: CodingIdentifier });
    const Bounded = vv.array(Item, { min: 1, max: 1 }, UNIQUE);
    const Stored = storedRoot(Bounded, { origin: Origin });
    expect(Stored.parse({ value: [{ name: "One", origin: "scan" }] }).value).toHaveLength(1);
    expect(Stored.safeParse({ value: [] }).success).toBe(false);
    expect(Stored.safeParse({ value: [{ name: "One", origin: "scan" }, { name: "Two", origin: "ai" }] }).success).toBe(false);
  });
  it("F12 selects union branches using original values", () => {
    const Domain = vv.object({ value: vv.union([vv.object({ value: vv.literal("same"), first: vv.literal("x").default("x") }), vv.object({ value: vv.literal("same") })]) });
    const Stored = vv.augment(Domain, { targets: [".value"], fields: { origin: Origin } });
    expect(Stored.parse({ value: { value: "same", origin: "scan" } }).value).toHaveProperty("first");
  });
  it("F13 metadata cannot repair original predicate failure", () => {
    expect(AliasSchema.safeParse(goodAlias).success).toBe(true);
    expect(StoredAlias.safeParse({ value: { ...goodAlias, origin: "scan" } }).success).toBe(true);
    expect(AliasSchema.safeParse(badAlias).success).toBe(false);
    expect(StoredAlias.safeParse({ value: { ...badAlias, origin: "scan" } }).success).toBe(false);
  });
  it("F14 keeps defaults on unaffected fields visible to predicates", () => {
    const Domain = vv.object({ mode: vv.enum(["base", "custom"]).default("base"), name: CodingIdentifier });
    const Refined = vv.refine(Domain, value => value.mode === "base", "mode");
    const Stored = storedRoot(Refined, { origin: Origin });
    expect(Stored.parse({ value: { name: "One", origin: "scan" } }).value.mode).toBe("base");
  });
  it("F18 handles throwing original predicates as parser failures", () => {
    const Throws = vv.refine(Base, () => { throw new Error("predicate"); }, "predicate");
    expect(() => Throws.parse(goodAlias)).toThrow(/predicate/u);
  });
  it("F19 preserves explicit JSON exposure on original fields", () => {
    const Exposed = vv.JSONEXPOSED(vv.val(CodingIdentifier));
    const Domain = vv.object({ hidden: vv.val(CodingIdentifier), exposed: Exposed });
    const Stored = storedRoot(Domain, { origin: Origin });
    const parsed = Stored.parse({ value: { hidden: "Secret", exposed: "Public", origin: "scan" } });
    expect(JSON.stringify(parsed)).toContain('"exposed":"Public"');
  });
  it("F20 redacts metadata and excludes it from projected domain expectations", () => {
    const Secret = vv.val(SecretText);
    const Stored = storedRoot(Base, { secret: Secret });
    const parsed = Stored.parse({ value: { ...goodAlias, secret: "hidden" } });
    expect(JSON.stringify(parsed)).toContain('"secret":"****"');
  });
  it("F21 rejects invalid originals and invalid metadata independently", () => {
    expect(AliasSchema.safeParse(goodAlias).success).toBe(true);
    expect(StoredAlias.safeParse({ value: { ...goodAlias, origin: "scan" } }).success).toBe(true);
    expect(StoredAlias.safeParse({ value: { ...badAlias, origin: "scan" } }).success).toBe(false);
    expect(StoredAlias.safeParse({ value: { ...goodAlias, origin: "robot" } }).success).toBe(false);
    expect(StoredAlias.safeParse({ value: { ...badAlias, origin: "robot" } }).success).toBe(false);
  });
  it("F22 preserves strict unknown-key handling at marked and unmarked nodes", () => {
    const Domain = vv.object({ marked: Base, plain: Base });
    const Stored = vv.augment(Domain, { targets: [".marked"], fields: { origin: Origin } });
    expect(Stored.safeParse({ marked: { ...goodAlias, origin: "scan" }, plain: goodAlias }).success).toBe(true);
    expect(Domain.safeParse({ marked: goodAlias, plain: goodAlias, origin: "scan", extra: true }).success).toBe(false);
    expect(Stored.safeParse({ marked: { ...goodAlias, origin: "scan" }, plain: { ...goodAlias, origin: "scan" } }).success).toBe(false);
  });
});

function originalConstraintTypeAssertions(): void {
  const proof = vv.invariant(WHOLE_ID, (value: { readonly inner: VVInfer<typeof Base> }) => value.inner.mode === "alias", "alias");
  const Domain = vv.refine(vv.object({ inner: Base }), proof);
  const Stored = storedRoot(Domain, { origin: Origin });
  const stored = Stored.parse({ value: { inner: goodAlias, origin: "scan" } });
  // @ts-expect-error metadata makes the whole object different from its original refined proof type
  const original: VVInfer<typeof Domain> = stored;
  const Items = vv.array(vv.object({ name: CodingIdentifier }), { min: 0, max: 2 }, UNIQUE);
  const StoredItems = storedRoot(Items, { origin: Origin });
  // @ts-expect-error an augmented array cannot claim the original array's exact proof
  const originalArray: VVInfer<typeof Items> = StoredItems.parse({ value: [{ name: "One", origin: "scan" }] }).value;
  const unchanged = vv.refine(vv.object({ child: vv.refine(Base, value => value.mode === "alias", "alias") }), value => true, "root");
  const unchangedStored = storedRoot(unchanged, { origin: Origin });
  const childProof: VVInfer<typeof Base> = unchangedStored.parse({ value: { child: goodAlias, origin: "scan" } }).value.child;
  void [original, originalArray, childProof];
}
void originalConstraintTypeAssertions;
