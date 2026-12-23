import { describe, expect, it, vi } from "vitest";
import { CodingIdentifier } from "../src/prebuilt/index.js";
import { ALLOWDUPS, UNIQUE, vv, type InvariantDescriptor } from "../src/zod/index.js";

const accepted = (value: string): boolean => value === "accepted";
const A_ID = Symbol("A");
const A_ID_SAME_DESCRIPTION = Symbol("A");
const B_ID = Symbol("B");
const SELECTOR_ID = Symbol("selector");
const OTHER_SELECTOR_ID = Symbol("selector");
const COUNTED_ID = Symbol("counted");
const COUNTED_SELECTOR_ID = Symbol("counted-selector");
const UNION_OVERLAP_ID = Symbol("union-overlap");
const FAILED_BRANCH_ID = Symbol("failed-branch");
const selectValue = (value: string): string => value;

function refinedValue<const Id extends symbol>(proof: InvariantDescriptor<Id, string>) {
  const value = vv.enum(["accepted", "other"] as const);
  return vv.refine(value, proof);
}

function arrayObject(bounds: { min: number; max: number }, policy: typeof UNIQUE | typeof ALLOWDUPS) {
  return vv.object({ values: vv.array(vv.enum(["accepted", "other"] as const), bounds, policy) });
}

describe("vv.object().is() compatibility contract", () => {
  it("R01-R05 recognizes direct, safeParse, repeated, and separately parsed outputs", () => {
    const A = vv.object({ value: vv.enum(["accepted"] as const) });
    const first = A.parse({ value: "accepted" });
    const secondResult = A.safeParse({ value: "accepted" });
    expect(A.is(first)).toBe(true);
    expect(secondResult.success).toBe(true);
    if (secondResult.success) expect(A.is(secondResult.data)).toBe(true);
    expect(A.is(A.parse({ value: "accepted" }))).toBe(true);
  });

  it("R06/R16-R17 rejects incompatible outputs and non-object values", () => {
    const A = vv.object({ value: vv.literal("a") });
    const B = vv.object({ value: vv.literal("b") });
    const parsedB = B.parse({ value: "b" });
    expect(A.is(parsedB)).toBe(false);
    expect(A.is(null)).toBe(false);
    expect(A.is(undefined)).toBe(false);
    expect(A.is("a")).toBe(false);
    expect(A.is(1)).toBe(false);
    expect(A.is(() => undefined)).toBe(false);
    expect(A.is([])).toBe(false);
    expect(A.is({})).toBe(false);
  });

  it("S03 rejects literal mismatches, missing required fields, and incompatible present optional fields", () => {
    const Required = vv.object({ value: vv.literal("accepted"), count: vv.literal("one") });
    const WrongLiteral = vv.object({ value: vv.literal("other"), count: vv.literal("one") });
    const MissingField = vv.object({ value: vv.literal("accepted") });
    const OptionalOther = vv.object({ value: vv.literal("accepted"), count: vv.optional("two") });
    const OptionalMatch = vv.object({ value: vv.literal("accepted"), count: vv.optional("one") });
    expect(Required.is(Required.parse({ value: "accepted", count: "one" }))).toBe(true);
    expect(Required.is(WrongLiteral.parse({ value: "other", count: "one" }))).toBe(false);
    expect(Required.is(MissingField.parse({ value: "accepted" }))).toBe(false);
    expect(OptionalOther.is(OptionalOther.parse({ value: "accepted" }))).toBe(true);
    expect(OptionalOther.is(OptionalOther.parse({ value: "accepted", count: "two" }))).toBe(true);
    expect(OptionalMatch.is(OptionalOther.parse({ value: "accepted", count: "two" }))).toBe(false);
  });

  it("R07-R11 recognizes the actual nested objects and arrays returned by parsing", () => {
    const Child = vv.object({ value: vv.literal("accepted") });
    const Parent = vv.object({ child: Child, children: vv.array(Child, { min: 1, max: 2 }, UNIQUE) });
    const parsed = Parent.parse({ child: { value: "accepted" }, children: [{ value: "accepted" }] });
    expect(Parent.is(parsed)).toBe(true);
    expect(Child.is(parsed.child)).toBe(true);
    expect(Child.is(parsed.children[0])).toBe(true);
  });

  it("S01 recognizes compatible independently declared nested schemas", () => {
    const ChildA = vv.object({ value: vv.literal("accepted") });
    const ChildB = vv.object({ value: vv.literal("accepted") });
    const ParentA = vv.object({ child: ChildA });
    const ParentB = vv.object({ child: ChildB });
    expect(ParentA.is(ParentB.parse({ child: { value: "accepted" } }))).toBe(true);
  });

  it("R21 distinguishes untagged object variants by their fields and nested arrays", () => {
    const Field = vv.object({ name: vv.literal("item"), fields: vv.array(vv.literal("field"), { min: 1, max: 2 }, UNIQUE) });
    const Method = vv.object({ name: vv.literal("item"), overloads: vv.array(vv.literal("method"), { min: 0, max: 2 }, ALLOWDUPS) });
    const field = Field.parse({ name: "item", fields: ["field"] });
    const method = Method.parse({ name: "item", overloads: [] });
    expect(Reflect.has(field, "kind")).toBe(false);
    expect(Reflect.has(method, "kind")).toBe(false);
    expect(Field.is(field)).toBe(true);
    expect(Method.is(method)).toBe(true);
    expect(Field.is(method)).toBe(false);
    expect(Method.is(field)).toBe(false);
  });

  it("S02 distinguishes domain classes from values with the same visible string", () => {
    const Domain = vv.object({ value: vv.val(CodingIdentifier) });
    const Plain = vv.object({ value: vv.literal("Accepted") });
    expect(Domain.is(Plain.parse({ value: "Accepted" }))).toBe(false);
    expect(Plain.is(Domain.parse({ value: "Accepted" }))).toBe(false);
  });

  it("S04 does not accept a prototype-forged domain value as parsed evidence", () => {
    const Domain = vv.object({ value: vv.val(CodingIdentifier) });
    const forged = Object.create(CodingIdentifier.prototype) as CodingIdentifier;
    expect(Domain.is(Domain.parse({ value: "Accepted" }))).toBe(true);
    expect(Domain.is({ value: forged })).toBe(false);
  });

  it("S05-S07 recognizes legitimate augmented output through a compatible base schema and its projection", () => {
    const Base = vv.object({ value: vv.literal("accepted") });
    const Domain = vv.object({ item: Base });
    const Augmented = vv.augment(Domain, {
      targets: [".item"],
      fields: { source: vv.literal("user") },
    });
    const EquivalentBase = vv.object({ value: vv.literal("accepted") });
    const EquivalentDomain = vv.object({ item: EquivalentBase });
    const EquivalentAugmented = vv.augment(EquivalentDomain, {
      targets: [".item"],
      fields: { source: vv.literal("user") },
    });
    const DifferentAugmented = vv.augment(EquivalentDomain, {
      targets: [".item"],
      fields: { source: vv.literal("system") },
    });
    const augmented = Augmented.parse({ item: { value: "accepted", source: "user" } });
    const equivalentAugmented = EquivalentAugmented.parse({ item: { value: "accepted", source: "user" } });
    const differentAugmented = DifferentAugmented.parse({ item: { value: "accepted", source: "system" } });
    const baseOnly = Domain.parse({ item: { value: "accepted" } });
    expect(Augmented.is(augmented)).toBe(true);
    expect(EquivalentAugmented.is(augmented)).toBe(true);
    expect(Augmented.is(equivalentAugmented)).toBe(true);
    expect(Augmented.is(differentAugmented)).toBe(false);
    expect(Augmented.is(baseOnly)).toBe(false);
    expect(Base.is(augmented.item)).toBe(true);
    expect(EquivalentBase.is(augmented.item)).toBe(true);
    expect(Base.is(equivalentAugmented.item)).toBe(true);
    expect(Base.is(EquivalentAugmented.projectOriginal(equivalentAugmented).item)).toBe(true);
    const projected = Augmented.projectOriginal(augmented);
    expect(Base.is(projected.item)).toBe(true);
  });

  it("R12/R19 rejects raw input and failed parse inputs", () => {
    const A = vv.object({ value: vv.literal("accepted") });
    const raw = { value: "accepted" };
    expect(A.is(raw)).toBe(false);
    const failed = { value: "wrong" };
    expect(A.safeParse(failed).success).toBe(false);
    expect(A.is(failed)).toBe(false);
  });

  it("R15/P01 recognizes independently declared schemas with the same named proof in both directions", () => {
    const proofA = vv.invariant(A_ID, accepted, "value rejected");
    const proofB = vv.invariant(A_ID, accepted, "value rejected");
    const A = vv.object({ value: refinedValue(proofA) });
    const B = vv.object({ value: refinedValue(proofB) });
    expect(A.is(B.parse({ value: "accepted" }))).toBe(true);
    expect(B.is(A.parse({ value: "accepted" }))).toBe(true);
  });

  it("P02/P03 rejects a missing or different named proof, including a token with the same description", () => {
    const A = vv.object({ value: refinedValue(vv.invariant(A_ID, accepted, "value rejected")) });
    const B = vv.object({ value: refinedValue(vv.invariant(B_ID, accepted, "value rejected")) });
    const C = vv.object({ value: refinedValue(vv.invariant(A_ID_SAME_DESCRIPTION, accepted, "value rejected")) });
    expect(A.is(B.parse({ value: "accepted" }))).toBe(false);
    expect(A.is(C.parse({ value: "accepted" }))).toBe(false);
  });

  it("P04 accepts extra named proofs but requires every proof declared by the target", () => {
    const A = vv.object({ value: refinedValue(vv.invariant(A_ID, accepted, "value rejected")) });
    const B = vv.object({ value: refinedValue(vv.invariant(B_ID, accepted, "value rejected")) });
    const AB = vv.object({ value: vv.refine(refinedValue(vv.invariant(A_ID, accepted, "value rejected")), vv.invariant(B_ID, accepted, "value rejected")) });
    expect(A.is(AB.parse({ value: "accepted" }))).toBe(true);
    expect(B.is(AB.parse({ value: "accepted" }))).toBe(true);
    expect(AB.is(A.parse({ value: "accepted" }))).toBe(false);
  });

  it("P05 accepts the same named proofs in either composition order", () => {
    const proofA = vv.invariant(A_ID, accepted, "value rejected");
    const proofB = vv.invariant(B_ID, accepted, "value rejected");
    const AB = vv.object({ value: vv.refine(vv.refine(vv.enum(["accepted"] as const), proofA), proofB) });
    const BA = vv.object({ value: vv.refine(vv.refine(vv.enum(["accepted"] as const), proofB), proofA) });
    expect(AB.is(BA.parse({ value: "accepted" }))).toBe(true);
    expect(BA.is(AB.parse({ value: "accepted" }))).toBe(true);
  });

  it("P06 does not infer a named proof from a matching value", () => {
    const A = vv.object({ value: refinedValue(vv.invariant(A_ID, accepted, "value rejected")) });
    const Base = vv.object({ value: vv.enum(["accepted"] as const) });
    expect(A.is(Base.parse({ value: "accepted" }))).toBe(false);
    expect(A.is(A.parse({ value: "accepted" }))).toBe(true);
  });

  it("P07/R26 does not grant one branch's proof to another successful branch", () => {
    const onlyOther = (value: string): boolean => value === "other";
    const A = vv.object({ value: refinedValue(vv.invariant(FAILED_BRANCH_ID, onlyOther, "value rejected")) });
    const B = vv.object({ value: refinedValue(vv.invariant(B_ID, accepted, "value rejected")) });
    const Either = vv.union([B, A] as const);
    const returnedByB = Either.parse({ value: "accepted" });
    expect(B.is(returnedByB)).toBe(true);
    expect(A.is(returnedByB)).toBe(false);
    expect(A.is(A.parse({ value: "other" }))).toBe(true);
  });

  it("P09 requires evidence for an anonymous refinement without rerunning it", () => {
    let calls = 0;
    const Anonymous = vv.object({ value: vv.refine(vv.enum(["accepted"] as const), value => { calls += 1; return accepted(value); }) });
    const Base = vv.object({ value: vv.enum(["accepted"] as const) });
    const parsed = Anonymous.parse({ value: "accepted" });
    const afterParse = calls;
    expect(Anonymous.is(parsed)).toBe(true);
    expect(Anonymous.is(Base.parse({ value: "accepted" }))).toBe(false);
    expect(calls).toBe(afterParse);
  });

  it("Q01 accepts separately declared arrays with equal bounds and policy", () => {
    const A = arrayObject({ min: 1, max: 3 }, UNIQUE);
    const B = arrayObject({ min: 1, max: 3 }, UNIQUE);
    expect(A.is(B.parse({ values: ["accepted"] }))).toBe(true);
    expect(B.is(A.parse({ values: ["accepted"] }))).toBe(true);
  });

  it("Q02/Q03/Q04 rejects different bounds or duplicate policies even when the value meets both", () => {
    const A = arrayObject({ min: 1, max: 3 }, UNIQUE);
    const differentMin = arrayObject({ min: 0, max: 3 }, UNIQUE);
    const differentMax = arrayObject({ min: 1, max: 4 }, UNIQUE);
    const allowDuplicates = arrayObject({ min: 1, max: 3 }, ALLOWDUPS);
    const input = { values: ["accepted"] as const };
    expect(A.is(differentMin.parse(input))).toBe(false);
    expect(differentMin.is(A.parse(input))).toBe(false);
    expect(A.is(differentMax.parse(input))).toBe(false);
    expect(differentMax.is(A.parse(input))).toBe(false);
    expect(A.is(allowDuplicates.parse(input))).toBe(false);
    expect(allowDuplicates.is(A.parse(input))).toBe(false);
  });

  it("Q09 rejects empty arrays whose declared element contracts differ", () => {
    const A = vv.object({ values: vv.array(vv.enum(["accepted"] as const), { min: 0, max: 2 }, UNIQUE) });
    const B = vv.object({ values: vv.array(vv.enum(["other"] as const), { min: 0, max: 2 }, UNIQUE) });
    expect(A.is(B.parse({ values: [] }))).toBe(false);
  });

  it("R13/R14 rejects assembled and copied outputs while accepting the parsed output", () => {
    const A = vv.object({ value: vv.enum(["accepted", "other"] as const) });
    const parsed = A.parse({ value: "accepted" });
    expect(A.is(parsed)).toBe(true);
    expect(A.is({ ...parsed })).toBe(false);
    expect(A.is({ value: "accepted" })).toBe(false);
  });

  it("R18 returns false for hostile untrusted roots without reading their properties", () => {
    const A = vv.object({ value: vv.enum(["accepted"] as const) });
    let touches = 0;
    const hostile = new Proxy({}, {
      get: () => { touches += 1; throw new Error("get trap ran"); },
      ownKeys: () => { touches += 1; throw new Error("ownKeys trap ran"); },
      getOwnPropertyDescriptor: () => { touches += 1; throw new Error("descriptor trap ran"); },
    });
    expect(() => A.is(hostile)).not.toThrow();
    expect(A.is(hostile)).toBe(false);
    expect(touches).toBe(0);
  });

  it("P08 does not execute invariant predicates during recognition", () => {
    let calls = 0;
    const predicate = (value: string): boolean => { calls += 1; return accepted(value); };
    const proof = vv.invariant(COUNTED_ID, predicate, "value rejected");
    const A = vv.object({ value: vv.refine(vv.enum(["accepted", "other"] as const), proof) });
    const parsed = A.parse({ value: "accepted" });
    const afterParse = calls;
    expect(A.is(parsed)).toBe(true);
    expect(A.is({ value: "accepted" })).toBe(false);
    expect(calls).toBe(afterParse);
  });

  it("R20 recognizes an overlapping output through either compatible branch", () => {
    let branchChecks = 0;
    const sameProof = vv.invariant(UNION_OVERLAP_ID, (value: string) => { branchChecks += 1; return value === "accepted"; }, "value rejected");
    const Left = vv.object({ value: vv.refine(vv.enum(["accepted"] as const), sameProof) });
    const Right = vv.object({ value: vv.refine(vv.enum(["accepted"] as const), sameProof) });
    const Union = vv.union([Left, Right] as const);
    const result = Union.parse({ value: "accepted" });
    expect(branchChecks).toBe(1);
    expect(Left.is(result)).toBe(true);
    expect(Right.is(result)).toBe(true);
    expect(branchChecks).toBe(1);
  });

  it("R20 keeps the union's existing first-success parse order", () => {
    let leftCalls = 0;
    let rightCalls = 0;
    const Left = vv.transform(vv.literal("accepted"), () => { leftCalls += 1; return "left" as const; });
    const Right = vv.transform(vv.literal("accepted"), () => { rightCalls += 1; return "right" as const; });
    const Union = vv.union([Left, Right] as const);
    expect(Union.parse("accepted")).toBe("left");
    expect(leftCalls).toBe(1);
    expect(rightCalls).toBe(0);
  });

  it("Q05/Q06 distinguishes uniqueness selector tokens by identity", () => {
    const keyA = vv.invariantKey(SELECTOR_ID, selectValue);
    const keyB = vv.invariantKey(OTHER_SELECTOR_ID, selectValue);
    const A = vv.object({ values: vv.array(vv.enum(["accepted", "other"] as const), { min: 1, max: 2 }, UNIQUE, keyA) });
    const AAgain = vv.object({ values: vv.array(vv.enum(["accepted", "other"] as const), { min: 1, max: 2 }, UNIQUE, keyA) });
    const B = vv.object({ values: vv.array(vv.enum(["accepted", "other"] as const), { min: 1, max: 2 }, UNIQUE, keyB) });
    expect(A.is(AAgain.parse({ values: ["accepted"] }))).toBe(true);
    expect(AAgain.is(A.parse({ values: ["accepted"] }))).toBe(true);
    expect(A.is(B.parse({ values: ["accepted"] }))).toBe(false);
    expect(B.is(A.parse({ values: ["accepted"] }))).toBe(false);
  });

  it("Q07 rejects structural uniqueness when the target requires a named selector", () => {
    const key = vv.invariantKey(SELECTOR_ID, selectValue);
    const Named = vv.object({ values: vv.array(vv.enum(["accepted"] as const), { min: 1, max: 2 }, UNIQUE, key) });
    const Structural = vv.object({ values: vv.array(vv.enum(["accepted"] as const), { min: 1, max: 2 }, UNIQUE) });
    expect(Named.is(Structural.parse({ values: ["accepted"] }))).toBe(false);
  });

  it("Q08 does not rerun uniqueness selectors during recognition", () => {
    let calls = 0;
    const selector = (value: string): string => { calls += 1; return value; };
    const key = vv.invariantKey(COUNTED_SELECTOR_ID, selector);
    const A = vv.object({ values: vv.array(vv.enum(["accepted", "other"] as const), { min: 1, max: 2 }, UNIQUE, key) });
    const parsed = A.parse({ values: ["accepted"] });
    const afterParse = calls;
    expect(A.is(parsed)).toBe(true);
    expect(A.is({ values: ["accepted"] })).toBe(false);
    expect(calls).toBe(afterParse);
  });

  it("R22-R23 does not revalidate or expose domain values during recognition", () => {
    let refinements = 0;
    const expose = vi.spyOn(CodingIdentifier.prototype, "exposeUnchecked");
    const normalize = vi.spyOn(CodingIdentifier, "tryParse");
    const serialize = vi.spyOn(CodingIdentifier.prototype, "toJSON");
    const A = vv.object({
      value: vv.refine(vv.val(CodingIdentifier), value => { refinements += 1; return value.exposeUnchecked() === "Accepted"; }),
    });
    const parsed = A.parse({ value: "Accepted" });
    const afterParse = refinements;
    const normalizeCalls = normalize.mock.calls.length;
    const exposureCalls = expose.mock.calls.length;
    const serializeCalls = serialize.mock.calls.length;
    expect(A.is(parsed)).toBe(true);
    expect(A.is({ value: parsed.value })).toBe(false);
    expect(refinements).toBe(afterParse);
    expect(normalize).toHaveBeenCalledTimes(normalizeCalls);
    expect(expose).toHaveBeenCalledTimes(exposureCalls);
    expect(serialize).toHaveBeenCalledTimes(serializeCalls);
    normalize.mockRestore();
    expose.mockRestore();
    serialize.mockRestore();
  });

  it("Q10 accepts compatible empty arrays", () => {
    const A = arrayObject({ min: 0, max: 2 }, UNIQUE);
    const B = arrayObject({ min: 0, max: 2 }, UNIQUE);
    expect(A.is(B.parse({ values: [] }))).toBe(true);
  });

  it("Q14 rejects an ordinary object containing a copied constrained array", () => {
    const A = arrayObject({ min: 1, max: 3 }, UNIQUE);
    const parsed = A.parse({ values: ["accepted"] });
    expect(A.is({ values: [...parsed.values] })).toBe(false);
  });

  it("Q11-Q12 checks map key, value, and exact bounds, including empty maps", () => {
    const MapA = vv.recordMap(CodingIdentifier, vv.enum(["accepted"] as const), { min: 0, max: 2 });
    const MapB = vv.recordMap(CodingIdentifier, vv.enum(["accepted"] as const), { min: 0, max: 2 });
    const MapDifferentBounds = vv.recordMap(CodingIdentifier, vv.enum(["accepted"] as const), { min: 0, max: 3 });
    const MapDifferentValues = vv.recordMap(CodingIdentifier, vv.enum(["other"] as const), { min: 0, max: 2 });
    const A = vv.object({ entries: MapA });
    const B = vv.object({ entries: MapB });
    const Bounds = vv.object({ entries: MapDifferentBounds });
    const Values = vv.object({ entries: MapDifferentValues });
    expect(A.is(B.parse({ entries: {} }))).toBe(true);
    expect(A.is(Bounds.parse({ entries: {} }))).toBe(false);
    expect(A.is(Values.parse({ entries: {} }))).toBe(false);
  });

  it("R24 does not add keys, symbols, prototype changes, or serialization changes during recognition", () => {
    const A = vv.object({ value: vv.literal("accepted") });
    const parsed = A.parse({ value: "accepted" });
    const ownKeys = Reflect.ownKeys(parsed);
    const prototype = Object.getPrototypeOf(parsed);
    const json = JSON.stringify(parsed);
    expect(A.is(parsed)).toBe(true);
    expect(Reflect.ownKeys(parsed)).toEqual(ownKeys);
    expect(Object.getPrototypeOf(parsed)).toBe(prototype);
    expect(JSON.stringify(parsed)).toBe(json);
  });

  it("R25 checks present optional and nullable child values", () => {
    const A = vv.object({ optional: vv.optional("accepted"), nullable: vv.literal("accepted").nullable() });
    const parsed = A.parse({ optional: "accepted", nullable: "accepted" });
    expect(A.is(parsed)).toBe(true);
    expect(A.is(A.parse({ optional: "accepted", nullable: null }))).toBe(true);
    expect(A.is({ nullable: "accepted" })).toBe(false);
    expect(A.is({ optional: "accepted", nullable: null })).toBe(false);
  });

  it("S09 keeps parsed output recognized if the original raw input later changes", () => {
    const A = vv.object({ nested: vv.object({ value: vv.literal("accepted") }) });
    const raw = { nested: { value: "accepted" } };
    const parsed = A.parse(raw);
    raw.nested.value = "changed";
    expect(A.is(parsed)).toBe(true);
    expect(parsed.nested.value).toBe("accepted");
    expect(raw.nested.value).toBe("changed");
  });

  it("S08 keeps recognition after attempted mutations of parsed containers", () => {
    const A = vv.object({
      nested: vv.object({ value: vv.literal("accepted") }),
      values: vv.array(vv.literal("accepted"), { min: 1, max: 2 }, UNIQUE),
    });
    const parsed = A.parse({ nested: { value: "accepted" }, values: ["accepted"] });
    expect(Reflect.set(parsed, "extra", true)).toBe(false);
    expect(Reflect.deleteProperty(parsed.nested, "value")).toBe(false);
    expect(Reflect.set(parsed.values, 0, "other")).toBe(false);
    expect(Reflect.set(parsed.values, "length", 0)).toBe(false);
    expect(A.is(parsed)).toBe(true);
  });

  it("R27-R28 restores recognition only after a normal parse, not after JSON round trip", () => {
    const A = vv.object({ value: vv.literal("accepted") });
    const parsed = A.parse({ value: "accepted" });
    const roundTripped = JSON.parse(JSON.stringify(parsed)) as unknown;
    expect(A.is(roundTripped)).toBe(false);
    expect(A.is(A.parse(roundTripped))).toBe(true);
  });

  it("R14 rejects a changed spread copy and recognizes a valid reparse", () => {
    const A = vv.object({ value: vv.literal("accepted") });
    const parsed = A.parse({ value: "accepted" });
    const changed = { ...parsed, value: "accepted" as const };
    expect(A.is(changed)).toBe(false);
    expect(A.is(A.parse(changed))).toBe(true);
  });
});
