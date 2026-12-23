import { ALLOWDUPS, UNIQUE, vv, type VVInfer } from "../packages/vv/src/zod/index.js";

const Shape = vv.object({ name: vv.literal("Ada") });
type ShapeOutput = VVInfer<typeof Shape>;

function preservesOutputNarrowing(value: unknown): void {
  if (Shape.is(value)) {
    const output: ShapeOutput = value;
    void output;
    // @ts-expect-error the predicate narrows to the declared output shape only.
    value.missing;
  }
}

const Field = vv.object({ kind: vv.literal("field"), name: vv.literal("name") });
const Method = vv.object({ kind: vv.literal("method"), name: vv.literal("call") });
type MemberOutput = VVInfer<typeof Field> | VVInfer<typeof Method>;

function narrowsClosedUnion(value: MemberOutput): "field" | "method" {
  if (Field.is(value)) {
    const kind: "field" = value.kind;
    return kind;
  }
  const kind: "method" = value.kind;
  return kind;
}

const PROOF_A = Symbol("proof-a");
const PROOF_B = Symbol("proof-b");
const acceptsValue = (value: "accepted"): boolean => value === "accepted";
const proofA = vv.invariant(PROOF_A, acceptsValue, "rejected");
const proofAAgain = vv.invariant(PROOF_A, acceptsValue, "rejected");
const proofB = vv.invariant(PROOF_B, acceptsValue, "rejected");
const SchemaA = vv.object({ value: vv.refine(vv.literal("accepted"), proofA) });
const SchemaAAgain = vv.object({ value: vv.refine(vv.literal("accepted"), proofAAgain) });
const SchemaB = vv.object({ value: vv.refine(vv.literal("accepted"), proofB) });
type SchemaAOutput = VVInfer<typeof SchemaA>;
const compatibleOutput: SchemaAOutput = SchemaAAgain.parse({ value: "accepted" });
void compatibleOutput;
// @ts-expect-error a different named invariant carries a different output proof.
const incompatibleOutput: SchemaAOutput = SchemaB.parse({ value: "accepted" });
void incompatibleOutput;

const ArrayExactA = vv.object({ values: vv.array(vv.literal("x"), { min: 1, max: 1 }, UNIQUE) });
const ArrayExactB = vv.object({ values: vv.array(vv.literal("x"), { min: 1, max: 1 }, UNIQUE) });
const ArrayDifferentBounds = vv.object({ values: vv.array(vv.literal("x"), { min: 0, max: 1 }, UNIQUE) });
type ArrayExactOutput = VVInfer<typeof ArrayExactA>;
const compatibleContainer: ArrayExactOutput = ArrayExactB.parse({ values: ["x"] });
void compatibleContainer;
// @ts-expect-error exact array bounds are part of the output proof.
const incompatibleContainer: ArrayExactOutput = ArrayDifferentBounds.parse({ values: ["x"] });
void incompatibleContainer;

const FieldMember = vv.object({ kind: vv.literal("field"), overloads: vv.array(vv.literal("field-overload"), { min: 1, max: 1 }, UNIQUE) });
const MethodMember = vv.object({ kind: vv.literal("method"), overloads: vv.array(vv.literal("method-overload"), { min: 0, max: 100 }, ALLOWDUPS) });
const CallableMember = vv.object({ kind: vv.literal("callable"), overloads: vv.array(vv.literal("method-overload"), { min: 1, max: 100 }, ALLOWDUPS) });
type ClassMember = VVInfer<typeof FieldMember> | VVInfer<typeof MethodMember> | VVInfer<typeof CallableMember>;

function narrowsClassMember(value: ClassMember): "field" | "method" | "callable" {
  if (FieldMember.is(value)) {
    const fieldOverload: "field-overload" = value.overloads[0];
    void fieldOverload;
    return value.kind;
  }
  if (MethodMember.is(value)) {
    const methodKind: "method" = value.kind;
    if (value.overloads.length === 0) return methodKind;
    const methodOverload: "method-overload" = value.overloads[0];
    void methodOverload;
    return methodKind;
  }
  const callableKind: "callable" = value.kind;
  const callableOverload: "method-overload" = value.overloads[0];
  void callableOverload;
  return callableKind;
}

void preservesOutputNarrowing;
void narrowsClosedUnion;
void narrowsClassMember;

const Augmented = vv.augment(vv.object({ item: vv.object({ value: vv.literal("base") }) }), {
  targets: [".item"],
  fields: { source: vv.literal("user") },
});
type AugmentedOutput = VVInfer<typeof Augmented>;
function narrowsAugmented(value: unknown): void {
  if (Augmented.is(value)) {
    const output: AugmentedOutput = value;
    const source: "user" = value.item.source;
    void [output, source];
  }
}
void narrowsAugmented;
