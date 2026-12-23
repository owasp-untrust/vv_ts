import { describe, expect, it } from "vitest";
import type { ArrayBoundsT } from "../src/zod/vvArray.js";
import { CodingIdentifier } from "../src/prebuilt/index.js";
import { ALLOWDUPS, JsonMap, UNIQUE, vv, type InputT, type VVInfer } from "../src/zod/index.js";

const IdentifierArray = vv.array(CodingIdentifier, { min: 1, max: 3 }, UNIQUE);
const Item = vv.object({ name: vv.enum(["A", "B"]), tag: vv.enum(["x", "y"]) });
const NAME_KEY_ID = Symbol("name");
const OTHER_KEY_ID = Symbol("selector");

describe("built-in type constraints (Batch B)", () => {
  it("B01 checks the array minimum boundary", () => {
    expect(IdentifierArray.safeParse(["One"]).success).toBe(true);
    expect(IdentifierArray.safeParse([]).success).toBe(false);
  });
  it("B02 checks the array maximum boundary", () => {
    expect(IdentifierArray.safeParse(["One", "Two", "Three"]).success).toBe(true);
    expect(IdentifierArray.safeParse(["One", "Two", "Three", "Four"]).success).toBe(false);
  });
  it("B03 distinguishes empty arrays with min zero and one", () => {
    expect(vv.array(CodingIdentifier, { min: 0, max: 1 }, UNIQUE).safeParse([]).success).toBe(true);
    expect(vv.array(CodingIdentifier, { min: 1, max: 1 }, UNIQUE).safeParse([]).success).toBe(false);
  });
  it("B09 UNIQUE rejects duplicates while ALLOWDUPS accepts them", () => {
    expect(vv.array("x", { min: 0, max: 3 }, UNIQUE).safeParse(["x", "x"]).success).toBe(false);
    expect(vv.array("x", { min: 0, max: 3 }, ALLOWDUPS).safeParse(["x", "x"]).success).toBe(true);
  });
  it("B10 rejects normalized-equivalent identifiers", () => {
    expect(IdentifierArray.safeParse([" Customer ", "Customer"]).success).toBe(false);
  });
  it("B11 rejects independently created structurally equal objects", () => {
    const UniqueItems = vv.array(Item, { min: 0, max: 3 }, UNIQUE);
    expect(UniqueItems.safeParse([{ name: "A", tag: "x" }, { name: "A", tag: "x" }]).success).toBe(false);
  });
  it("B12 accepts distinct values", () => {
    expect(vv.array(vv.enum(["x", "y"]), { min: 0, max: 3 }, UNIQUE).safeParse(["x", "y"]).success).toBe(true);
  });
  it("B13 applies a named selector to duplicate detection", () => {
    const nameKey = vv.invariantKey(NAME_KEY_ID, (value: VVInfer<typeof Item>) => value.name);
    const UniqueNames = vv.array(Item, { min: 0, max: 3 }, UNIQUE, nameKey);
    expect(UniqueNames.safeParse([{ name: "A", tag: "x" }, { name: "A", tag: "y" }]).success).toBe(false);
  });
  it("B17 rejects reuse of a selector token for another selector", () => {
    const token = Symbol("selector");
    vv.invariantKey(token, (value: VVInfer<typeof Item>) => value.name);
    expect(() => Reflect.apply(vv.invariantKey, vv, [token, (value: VVInfer<typeof Item>) => value.tag])).toThrow();
  });
  it("B20 enforces dynamic bounds at runtime", () => {
    const bounds: ArrayBoundsT = { min: 2, max: 2 };
    const Dynamic = vv.array(CodingIdentifier, bounds, UNIQUE);
    expect(Dynamic.safeParse(["One"]).success).toBe(false);
    expect(Dynamic.safeParse(["One", "Two"]).success).toBe(true);
  });
  it("B22 keeps anonymous selectors enforcing their rule", () => {
    const UniqueNames = vv.array(Item, { min: 0, max: 3 }, UNIQUE, value => value.name);
    expect(UniqueNames.safeParse([{ name: "A", tag: "x" }, { name: "A", tag: "y" }]).success).toBe(false);
  });
  it("B23 checks exact map boundaries", () => {
    const MapSchema = vv.recordMap(CodingIdentifier, vv.boolean(), { min: 1, max: 2 });
    expect(MapSchema.safeParse({ One: true }).success).toBe(true);
    expect(MapSchema.safeParse({}).success).toBe(false);
    expect(MapSchema.safeParse({ One: true, Two: false }).success).toBe(true);
    expect(MapSchema.safeParse({ One: true, Two: false, Three: true }).success).toBe(false);
  });
  it("B27 keeps validated map key normalization and duplicate handling", () => {
    const MapSchema = vv.recordMap(CodingIdentifier, vv.boolean(), { min: 0, max: 3 });
    const result = MapSchema.safeParse({ " Customer ": true, Customer: false });
    expect(result.success).toBe(false);
  });
  it("B29 rejects invalid bounds as configuration errors", () => {
    expect(() => vv.array(CodingIdentifier, { min: -1, max: 2 }, UNIQUE)).toThrow();
    expect(() => vv.array(CodingIdentifier, { min: 1.5, max: 2 }, UNIQUE)).toThrow();
    expect(() => vv.array(CodingIdentifier, { min: 3, max: 2 }, UNIQUE)).toThrow();
    expect(() => vv.recordMap(CodingIdentifier, vv.boolean(), { min: -1, max: 2 })).toThrow();
  });
  it("B31 leaves array and map JSON unchanged", () => {
    const values = IdentifierArray.parse(["One", "Two"]);
    const map = vv.recordMap(CodingIdentifier, vv.boolean(), { min: 0, max: 2 }).parse({ One: true });
    expect(JSON.stringify(values)).toBe('["One","Two"]');
    expect(JSON.stringify(map)).toBe('{"One":true}');
  });
});

function compileTimeConstraintAssertions(): void {
  const ArrayA = vv.array(CodingIdentifier, { min: 1, max: 3 }, UNIQUE);
  const ArrayA2 = vv.array(CodingIdentifier, { min: 1, max: 3 }, UNIQUE);
  const ArrayMin = vv.array(CodingIdentifier, { min: 2, max: 3 }, UNIQUE);
  const ArrayMax = vv.array(CodingIdentifier, { min: 1, max: 4 }, UNIQUE);
  const ArrayDuplicates = vv.array(CodingIdentifier, { min: 1, max: 3 }, ALLOWDUPS);
  const arrayA = ArrayA.parse(["One"]);
  const sameArray1: VVInfer<typeof ArrayA> = ArrayA2.parse(["Two"]);
  const sameArray2: VVInfer<typeof ArrayA2> = arrayA;
  void [sameArray1, sameArray2];
  // @ts-expect-error different minimum bounds are distinct constraints
  const minMismatch: VVInfer<typeof ArrayMin> = arrayA;
  // @ts-expect-error different maximum bounds are distinct constraints
  const maxMismatch: VVInfer<typeof ArrayMax> = arrayA;
  // @ts-expect-error uniqueness policy is part of the constraint
  const policyMismatch: VVInfer<typeof ArrayDuplicates> = arrayA;
  // @ts-expect-error a plain array does not prove it met bounds and uniqueness
  const rawArray: VVInfer<typeof ArrayA> = [CodingIdentifier.tryParse("One")._unsafeUnwrap()];
  void [minMismatch, maxMismatch, policyMismatch, rawArray];

  const selectorToken = Symbol("selector");
  const selectName = (value: VVInfer<typeof Item>): VVInfer<typeof Item>["name"] => value.name;
  const nameKey = vv.invariantKey(selectorToken, selectName);
  const nameKeyAgain = vv.invariantKey(selectorToken, selectName);
  const otherKey = vv.invariantKey(OTHER_KEY_ID, (value: VVInfer<typeof Item>) => value.tag);
  const NamedA = vv.array(Item, { min: 0, max: 3 }, UNIQUE, nameKey);
  const NamedA2 = vv.array(Item, { min: 0, max: 3 }, UNIQUE, nameKeyAgain);
  const NamedOther = vv.array(Item, { min: 0, max: 3 }, UNIQUE, otherKey);
  const Structural = vv.array(Item, { min: 0, max: 3 }, UNIQUE);
  const named = NamedA.parse([{ name: "A", tag: "x" }]);
  const sameNamed: VVInfer<typeof NamedA2> = named;
  // @ts-expect-error distinct selector tokens are incompatible
  const differentNamed: VVInfer<typeof NamedOther> = named;
  // @ts-expect-error named and structural uniqueness are distinct
  const namedToStructural: VVInfer<typeof Structural> = named;
  const wideSelector: symbol = Symbol("wide");
  // @ts-expect-error widened selector tokens cannot define a named proof
  vv.invariantKey(wideSelector, (value: VVInfer<typeof Item>) => value.name);
  // Reusing a selector token with a different selector is checked at runtime.
  vv.invariantKey(selectorToken, (value: VVInfer<typeof Item>) => value.tag);
  // @ts-expect-error legacy anonymous selector is not the named selector proof
  const namedFromLegacy: VVInfer<typeof NamedA> = vv.array(Item, { min: 0, max: 3 }, UNIQUE, value => value.name).parse([]);
  void [sameNamed, differentNamed, namedToStructural, namedFromLegacy];

  const broadBounds: ArrayBoundsT = { min: 1, max: 3 };
  const DynamicArray = vv.array(CodingIdentifier, broadBounds, UNIQUE);
  // @ts-expect-error widened dynamic bounds do not prove literal bounds
  const dynamicAsExact: VVInfer<typeof ArrayA> = DynamicArray.parse(["One"]);
  const MapA = vv.recordMap(CodingIdentifier, vv.boolean(), { min: 1, max: 3 });
  const MapA2 = vv.recordMap(CodingIdentifier, vv.boolean(), { min: 1, max: 3 });
  const MapMin = vv.recordMap(CodingIdentifier, vv.boolean(), { min: 2, max: 3 });
  const MapMax = vv.recordMap(CodingIdentifier, vv.boolean(), { min: 1, max: 4 });
  const map = MapA.parse({ One: true });
  const sameMap: VVInfer<typeof MapA2> = map;
  // @ts-expect-error different map minimum bounds are distinct
  const mapMinMismatch: VVInfer<typeof MapMin> = map;
  // @ts-expect-error different map maximum bounds are distinct
  const mapMaxMismatch: VVInfer<typeof MapMax> = map;
  // @ts-expect-error a plain JsonMap has no validated map bounds
  const plainMap: VVInfer<typeof MapA> = new JsonMap(CodingIdentifier, true);
  void [dynamicAsExact, sameMap, mapMinMismatch, mapMaxMismatch, plainMap];

  const rawArrayInput: InputT<typeof ArrayA> = ["One"];
  const rawMapInput: InputT<typeof MapA> = { One: true };
  void [rawArrayInput, rawMapInput];

  const DifferentNested = vv.object({ items: ArrayMin });
  const NestedUnion = vv.union([ArrayA, ArrayMin]);
  const nested = vv.object({ items: ArrayA }).parse({ items: ["One"] });
  // @ts-expect-error nested array constraints differ
  const nestedMismatch: VVInfer<typeof DifferentNested> = nested;
  const unionValue = NestedUnion.parse(["One"]);
  // @ts-expect-error a union does not prove one exact array constraint
  const unionMismatch: VVInfer<typeof ArrayA> = unionValue;
  void [nestedMismatch, unionMismatch];

  const OptionalArray = ArrayA.optional();
  const NullableArray = ArrayA.nullable();
  const DefaultArray = ArrayA.default(["One"]);
  const LazyArray = vv.lazy(() => ArrayA);
  const optional: VVInfer<typeof OptionalArray> = undefined;
  const nullable: VVInfer<typeof NullableArray> = null;
  const defaulted: VVInfer<typeof DefaultArray> = DefaultArray.parse(undefined);
  const lazy: VVInfer<typeof LazyArray> = LazyArray.parse(["One"]);
  void [optional, nullable, defaulted, lazy];

  const CombinedId = Symbol("combined");
  const Combined = vv.refine(vv.object({ items: ArrayA }), vv.invariant(CombinedId, (value: { readonly items: VVInfer<typeof ArrayA> }) => value.items.length > 0, "empty"));
  const combined = Combined.parse({ items: ["One"] });
  const retainedArray: VVInfer<typeof ArrayA> = combined.items;
  // @ts-expect-error object proof cannot replace the constrained child array proof
  const missingArrayProof: VVInfer<typeof Combined> = vv.refine(vv.object({ items: ArrayDuplicates }), vv.invariant(CombinedId, value => true, "empty")).parse({ items: ["One"] });
  void [retainedArray, missingArrayProof];
}
void compileTimeConstraintAssertions;
