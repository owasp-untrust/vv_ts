import { describe, expect, it } from "vitest";
import { CodingIdentifier } from "../src/prebuilt/index.js";
import { JsonMap, UNIQUE, vv } from "../src/zod/index.js";

const Base = vv.object({ name: CodingIdentifier, nested: vv.object({ values: vv.array(vv.enum(["a", "b"]), { min: 1, max: 2 }, UNIQUE) }) });
const exactId = Symbol("exact");
const mutableId = Symbol("mutable");
const Refined = vv.refine(Base, vv.invariant(exactId, (value: { readonly name: CodingIdentifier; readonly nested: unknown }) => Object.keys(value).length === 2, "shape"));
const validRaw = { name: "Customer", nested: { values: ["a"] as ("a" | "b")[] } };
function attemptMutation(action: () => unknown): void {
  try { action(); } catch { /* A rejected write is an allowed immutability result. */ }
}

describe("proof lifetime and immutability (Batch C)", () => {
  it("C04 Reflect.set cannot invalidate a refined object", () => {
    const value = Refined.parse(validRaw);
    const before = String(value.name);
    Reflect.set(value, "name", "Invalid");
    expect(String(value.name)).toBe(before);
  });
  it("C05 Reflect.deleteProperty cannot remove required fields", () => {
    const value = Refined.parse(validRaw);
    Reflect.deleteProperty(value, "name");
    expect(value.name).toBeDefined();
  });
  it("C06 defineProperty cannot replace fields or add keys", () => {
    const value = Refined.parse(validRaw);
    expect(() => Object.defineProperty(value, "name", { value: "Invalid" })).toThrow();
    expect(() => Object.defineProperty(value, "extra", { value: true })).toThrow();
    expect(Object.keys(value)).toEqual(["name", "nested"]);
  });
  it("C07 constrained arrays reject all mutation routes", () => {
    const values = vv.array(vv.enum(["a", "b"]), { min: 1, max: 2 }, UNIQUE).parse(["a"]);
    attemptMutation(() => Reflect.apply(Array.prototype.push, values, ["b"]));
    attemptMutation(() => Reflect.apply(Array.prototype.splice, values, [0, 1, "b"]));
    Reflect.set(values, "0", "b");
    Reflect.set(values, "length", 0);
    expect(values).toEqual(["a"]);
  });
  it("C08 later raw object mutation cannot change parsed output", () => {
    const raw = { name: "Customer", nested: { values: ["a"] as ("a" | "b")[] } };
    const parsed = Base.parse(raw);
    raw.name = "Changed";
    raw.nested.values.push("b");
    expect(String(parsed.name)).toBe("Customer");
    expect(parsed.nested.values).toEqual(["a"]);
  });
  it("C09 retained nested raw objects and arrays are detached", () => {
    const nested = { values: ["a"] as ("a" | "b")[] };
    const parsed = Base.parse({ name: "Customer", nested });
    nested.values[0] = "b";
    nested.values.push("b");
    expect(parsed.nested.values).toEqual(["a"]);
  });
  it("C10 leaves caller-owned input mutable", () => {
    const raw = { name: "Customer", nested: { values: ["a"] as ("a" | "b")[] } };
    Base.parse(raw);
    raw.name = "Changed";
    raw.nested.values.push("b");
    expect(raw).toEqual({ name: "Changed", nested: { values: ["a", "b"] } });
  });
  it("C11 mutable aliases cannot change validated output", () => {
    const value = Refined.parse(validRaw);
    const mutableAlias = value as unknown as { name: unknown; nested: { values: ("a" | "b")[] } };
    attemptMutation(() => { mutableAlias.name = "Invalid"; });
    attemptMutation(() => mutableAlias.nested.values.push("b"));
    expect(String(value.name)).toBe("Customer");
    expect(value.nested.values).toEqual(["a"]);
  });
  it("C12 map public mutation routes cannot invalidate constrained maps", () => {
    const MapSchema = vv.recordMap(CodingIdentifier, vv.boolean(), { min: 1, max: 2 });
    const map = MapSchema.parse({ One: true });
    attemptMutation(() => Reflect.apply(JsonMap.prototype.set, map, [CodingIdentifier.tryParse("Two")._unsafeUnwrap(), false]));
    attemptMutation(() => Reflect.apply(JsonMap.prototype.delete, map, [CodingIdentifier.tryParse("One")._unsafeUnwrap()]));
    const entries = map.entries().next().value;
    if (entries) Reflect.set(entries, 1, false);
    expect(map.size).toBe(1);
    expect(JSON.stringify(map)).toBe('{"One":true}');
  });
  it("C13 validated value classes keep their methods and disclosure", () => {
    const schema = vv.val(CodingIdentifier);
    const identifier = schema.parse("Customer");
    expect(identifier).toBeInstanceOf(CodingIdentifier);
    expect(identifier.toString()).toBe("Customer");
    expect(JSON.stringify(identifier)).toBe('"Customer"');
  });
  it("C14 tracked invariants reject unsupported mutable nodes", () => {
    class MutableNode { value = "before"; }
    const schema = vv.transform(vv.literal("node"), () => new MutableNode());
    const tracked = vv.refine(schema, vv.invariant(mutableId, (value: MutableNode) => value.value.length > 0, "mutable"));
    expect(Refined.safeParse(validRaw).success).toBe(true);
    expect(tracked.safeParse("node").success).toBe(false);
  });
  it("C15 nested wrappers protect constrained values", () => {
    const invalidRaw = { name: "Customer", nested: { values: [] as ("a" | "b")[] } };
    const optional = Refined.optional();
    const nullable = Refined.nullable();
    const defaulted = Refined.default(invalidRaw);
    const lazy = vv.lazy(() => Refined);
    expect(optional.safeParse(invalidRaw).success).toBe(false);
    expect(nullable.safeParse(invalidRaw).success).toBe(false);
    expect(defaulted.safeParse(undefined).success).toBe(false);
    expect(lazy.safeParse(invalidRaw).success).toBe(false);
  });
  it("C16 parsing one raw object twice yields independent values", () => {
    const raw = { name: "Customer", nested: { values: ["a"] as ("a" | "b")[] } };
    const first = Base.parse(raw);
    const second = Base.parse(raw);
    expect(first).not.toBe(second);
    expect(first.nested).not.toBe(second.nested);
    expect(first.nested.values).not.toBe(second.nested.values);
  });
  it("C17 failed parsing leaves caller input unchanged and mutable", () => {
    const raw = { name: "Customer", nested: { values: ["bad"] as string[] } };
    expect(Base.safeParse(raw).success).toBe(false);
    raw.name = "Changed";
    raw.nested.values.push("still mutable");
    expect(raw.name).toBe("Changed");
  });
  it("C18 projected values have the same mutation protection as direct values", () => {
    const Domain = vv.object({ item: Base });
    const Stored = vv.augment(Domain, { targets: [".item"], fields: { origin: vv.enum(["scan", "ai", "user"]) } });
    const snapshot = Stored.parse({ item: { ...validRaw, origin: "scan" } });
    const projected = Stored.projectOriginal(snapshot);
    Reflect.set(projected.item, "name", "Changed");
    expect(String(projected.item.name)).toBe("Customer");
  });
});

function immutableTypeAssertions(): void {
  const value = Refined.parse(validRaw);
  // @ts-expect-error proof-bearing outputs are readonly
  value.name = CodingIdentifier.tryParse("Other")._unsafeUnwrap();
  // @ts-expect-error nested objects are readonly
  value.nested.values = [];
  const constrained = vv.array(vv.enum(["a", "b"]), { min: 1, max: 2 }, UNIQUE).parse(["a"]);
  // @ts-expect-error constrained arrays are readonly
  constrained.push("b");
  // @ts-expect-error constrained arrays are readonly
  constrained.pop();
  // @ts-expect-error constrained arrays are readonly
  constrained.splice(0, 1);
  // @ts-expect-error constrained arrays are readonly
  constrained[0] = "b";
  const constrainedMap = vv.recordMap(CodingIdentifier, vv.boolean(), { min: 1, max: 2 }).parse({ One: true });
  // @ts-expect-error constrained maps do not expose mutation methods
  constrainedMap.set(CodingIdentifier.tryParse("Two")._unsafeUnwrap(), false);
  // @ts-expect-error constrained maps do not expose mutation methods
  constrainedMap.delete(CodingIdentifier.tryParse("One")._unsafeUnwrap());
  const mapEntries = constrainedMap.entries();
  void [mapEntries, constrained];
}
void immutableTypeAssertions;

