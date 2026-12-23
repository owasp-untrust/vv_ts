import { describe, expect, it } from "vitest";
import { CodingIdentifier } from "../src/prebuilt/index.js";
import { UNIQUE, vv, type VVInfer, type InputT, type VvSchema } from "../src/zod/index.js";

const Base = vv.object({
  name: CodingIdentifier,
  alias: vv.optional(CodingIdentifier),
  mode: vv.enum(["normal", "alias"]),
});
type BaseOutput = VVInfer<typeof Base>;
const A_ID = Symbol("A");
const A_ID_SAME_DESCRIPTION = Symbol("A");
const B_ID = Symbol("B");
const PARSED_ID = Symbol("parsed");
const aPredicate = (value: BaseOutput): boolean => value.mode === "alias" || value.alias === undefined;
const bPredicate = (value: BaseOutput): boolean => String(value.name) === "Allowed";
const A = vv.invariant(A_ID, aPredicate, "A failed");
const A2 = vv.invariant(A_ID, aPredicate, "A failed");
const A_OTHER = vv.invariant(A_ID_SAME_DESCRIPTION, aPredicate, "A failed");
const B = vv.invariant(B_ID, bPredicate, "B failed");
const RefinedA = vv.refine(Base, A);
const RefinedA2 = vv.refine(Base, A2);
const RefinedOther = vv.refine(Base, A_OTHER);
const RefinedB = vv.refine(Base, B);
const RefinedAB = vv.refine(RefinedA, B);
const validAB = { name: "Allowed", mode: "alias", alias: "Other" } as const;
const invalidA = { name: "Allowed", mode: "normal", alias: "Other" } as const;
const invalidB = { name: "Other", mode: "alias", alias: "Other" } as const;

describe("named invariants (Batch A)", () => {
  it("A01 parses valid input through A", () => {
    expect(RefinedA.parse(validAB)).toEqual(Base.parse(validAB));
  });
  it("A02 rejects invalid A with its message", () => {
    expect(() => RefinedA.parse(invalidA)).toThrow(/A failed/u);
  });
  it("A03 evaluates A on parsed domain values", () => {
    const seen: unknown[] = [];
    const descriptor = vv.invariant(PARSED_ID, (value: BaseOutput) => { seen.push(value.name); return true; }, "failed");
    vv.refine(Base, descriptor).parse(validAB);
    expect(seen[0]).toBeInstanceOf(CodingIdentifier);
  });
  it("A04 safeParse failure has no data", () => {
    const result = RefinedA.safeParse({ name: "Allowed", mode: "invalid", alias: "Other" });
    expect(result.success).toBe(false);
    if (!result.success) expect("data" in result).toBe(false);
  });
  it("A13 reuses one descriptor with independent validation", () => {
    expect(vv.refine(Base, A).safeParse(validAB).success).toBe(true);
    expect(vv.refine(Base, A).safeParse(invalidA).success).toBe(false);
  });
  it("A12 rejects reuse of one token for a different predicate", () => {
    expect(() => Reflect.apply(vv.invariant, vv, [A_ID, bPredicate, "conflict"])).toThrow();
  });
  it("A14 accepts A+B", () => expect(RefinedAB.safeParse(validAB).success).toBe(true));
  it("A15 rejects A-valid input that fails B", () => expect(() => RefinedAB.parse(invalidB)).toThrow(/B failed/u));
  it("A16 rejects B-valid input that fails A", () => expect(() => RefinedAB.parse(invalidA)).toThrow(/A failed/u));
  it("A20 repeated application retains validation", () => {
    expect(() => vv.refine(RefinedA, A).parse(invalidA)).toThrow(/A failed/u);
  });
  it("A21 proof data does not change JSON", () => {
    expect(JSON.stringify(RefinedA.parse(validAB))).toBe(JSON.stringify(Base.parse(validAB)));
  });
  it("A26 legacy anonymous refinement still validates", () => {
    expect(() => vv.refine(Base, aPredicate, "legacy A failed").parse(invalidA)).toThrow(/legacy A failed/u);
  });
  it("A29 invalid default cannot produce a refined value", () => {
    expect(() => RefinedA.default(invalidA).parse(undefined)).toThrow();
  });
  it("A30 valid default produces A", () => {
    const DefaultA = RefinedA.default(validAB);
    const value: VVInfer<typeof DefaultA> = DefaultA.parse(undefined);
    expect(value.name).toBeInstanceOf(CodingIdentifier);
  });
  it("A33 lazy exact schema retains child proofs", () => {
    type Node = { readonly name: BaseOutput["name"]; readonly value: VVInfer<typeof RefinedA> };
    const Recursive: VvSchema<Node> = vv.lazy(() => vv.object({ name: CodingIdentifier, value: RefinedA }));
    const node: Node = Recursive.parse({ name: "Node", value: validAB });
    expect(node.value.name).toBeInstanceOf(CodingIdentifier);
  });
  it("A35 extend preserves an unchanged refined child", () => {
    const Container = vv.object({ child: RefinedA }).extend({ label: vv.literal("x") });
    const value = Container.parse({ child: validAB, label: "x" });
    const child: VVInfer<typeof RefinedA> = value.child;
    expect(child.name).toBeInstanceOf(CodingIdentifier);
  });
  it("A36 exact shape predicate rejects an added key", () => {
    const Extended = Base.extend({ extra: vv.boolean() });
    const exact = vv.refine(Extended, value => Object.keys(value).sort().join(",") === "alias,mode,name", "shape");
    expect(() => exact.parse({ ...validAB, extra: true })).toThrow(/shape/u);
  });
});

// Compile-time cases use parser outputs as their positive controls.
function compileTimeAssertions(): void {
const parsedBase = Base.parse(validAB);
const parsedA = RefinedA.parse(validAB);
const parsedB = RefinedB.parse(validAB);
const parsedAB = RefinedAB.parse(validAB);
const inputA: InputT<typeof RefinedA> = validAB;
const sameAForward: VVInfer<typeof RefinedA> = RefinedA2.parse(validAB);
const sameAReverse: VVInfer<typeof RefinedA2> = RefinedA.parse(validAB);
const sameABForward: VVInfer<typeof RefinedAB> = vv.refine(RefinedB, A).parse(validAB);
const sameABReverse: VVInfer<typeof RefinedAB> = vv.refine(RefinedA, B).parse(validAB);
const unrefinedFromA: BaseOutput = parsedA;
const ownInferredA: VVInfer<typeof RefinedA> = parsedA;
void [inputA, sameAForward, sameAReverse, sameABForward, sameABReverse, unrefinedFromA, ownInferredA];
// @ts-expect-error A proof is required
const AFromBase: VVInfer<typeof RefinedA> = parsedBase;
// @ts-expect-error B does not prove A
const AFromB: VVInfer<typeof RefinedA> = parsedB;
// @ts-expect-error different unique-symbol tokens are distinct proofs
const AFromOther: VVInfer<typeof RefinedA> = RefinedOther.parse(validAB);
// @ts-expect-error A+B requires both proofs
const ABFromA: VVInfer<typeof RefinedAB> = parsedA;
// @ts-expect-error A+B requires both proofs
const ABFromB: VVInfer<typeof RefinedAB> = parsedB;
const AFromAB: VVInfer<typeof RefinedA> = parsedAB;
const BFromAB: VVInfer<typeof RefinedB> = parsedAB;
void [AFromBase, AFromB, AFromOther, ABFromA, ABFromB, AFromAB, BFromAB];
const legacyRefined = vv.refine(Base, aPredicate, "legacy").parse(validAB);
// @ts-expect-error an anonymous legacy refinement does not provide the named A proof
const namedAFromLegacy: VVInfer<typeof RefinedA> = legacyRefined;
void namedAFromLegacy;

const wideToken: symbol = Symbol("wide");
// @ts-expect-error a widened symbol cannot identify one invariant proof
vv.invariant(wideToken, aPredicate, "wide");
// Runtime registration owns this conflict check.
vv.invariant(A_ID, bPredicate, "different predicate");

const ObjectA = vv.object({ proof: RefinedA });
const ObjectB = vv.object({ proof: RefinedB });
const nestedA = ObjectA.parse({ proof: validAB });
// @ts-expect-error a B value cannot replace a nested A proof
const nestedB: VVInfer<typeof ObjectB> = nestedA;
const DeepA = vv.object({ nested: ObjectA });
const DeepB = vv.object({ nested: ObjectB });
const deepA = DeepA.parse({ nested: { proof: validAB } });
// @ts-expect-error a deeply nested A proof does not satisfy a B child schema
const deepB: VVInfer<typeof DeepB> = deepA;
const UnionAB = vv.union([RefinedA, RefinedB]);
const unionValue = UnionAB.parse(validAB);
// @ts-expect-error a union does not prove A for every branch
const unionAsA: VVInfer<typeof RefinedA> = unionValue;
void [nestedB, deepB, unionAsA];

const OptionalA = RefinedA.optional();
const optionalValid: VVInfer<typeof OptionalA> = undefined;
const optionalParsed: VVInfer<typeof OptionalA> = RefinedA.parse(validAB);
// @ts-expect-error Base output lacks A proof
const optionalInvalid: VVInfer<typeof OptionalA> = parsedBase;
// @ts-expect-error B output lacks A proof
const optionalInvalidB: VVInfer<typeof OptionalA> = parsedB;
const NullableA = RefinedA.nullable();
const nullableValid: VVInfer<typeof NullableA> = null;
// @ts-expect-error B output lacks A proof
const nullableInvalid: VVInfer<typeof NullableA> = parsedB;
void [optionalValid, optionalParsed, optionalInvalid, optionalInvalidB, nullableValid, nullableInvalid];

const ArrayA = vv.array(RefinedA, { min: 1, max: 2 }, UNIQUE);
const ArrayB = vv.array(RefinedB, { min: 1, max: 2 }, UNIQUE);
const arrayA = ArrayA.parse([validAB]);
// @ts-expect-error array element proofs differ
const arrayAsB: VVInfer<typeof ArrayB> = arrayA;
const MapA = vv.recordMap(CodingIdentifier, RefinedA, { min: 0, max: 2 });
const MapB = vv.recordMap(CodingIdentifier, RefinedB, { min: 0, max: 2 });
const mapA = MapA.parse({ Key: validAB });
// @ts-expect-error map value proofs differ
const mapAsB: VVInfer<typeof MapB> = mapA;
void [arrayAsB, mapAsB];

type ErasedSchema = import("../src/zod/vv.js").VvSchema<BaseOutput>;
const erased: ErasedSchema = RefinedA;
// @ts-expect-error widened schema annotation erases invariant proof identity
const erasedAsA: VVInfer<typeof RefinedA> = erased.parse(validAB);
void erasedAsA;

const spreadA = { ...parsedA };
// @ts-expect-error spread does not confer a validation proof
const spreadAsA: VVInfer<typeof RefinedA> = spreadA;
void spreadAsA;
const normalMode = "normal" as const;
const changedSpread = { ...parsedA, mode: normalMode };
// @ts-expect-error changed spread is not an A-validated output
const changedSpreadAsA: VVInfer<typeof RefinedA> = changedSpread;
void changedSpreadAsA;
const proofArray = ArrayA.parse([validAB]);
const spreadArray = [...proofArray];
// @ts-expect-error a copied constrained array was not validated
const copiedArray: VVInfer<typeof ArrayA> = spreadArray;
void copiedArray;

const RefinedObject = vv.refine(ObjectA, value => value.proof.mode === "alias", "container");
// @ts-expect-error refined root schemas do not expose object extension that could carry the whole-object proof
RefinedObject.extend({ label: vv.literal("x") });

const tokenChoice: typeof A_ID | typeof B_ID = Math.random() > 0.5 ? A_ID : B_ID;
// @ts-expect-error a union token is not one definite invariant identity
vv.invariant(tokenChoice, aPredicate, "choice");
}
void compileTimeAssertions;


