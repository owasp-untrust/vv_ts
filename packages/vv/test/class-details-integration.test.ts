import { describe, expect, it } from "vitest";
import { CodingIdentifier } from "../src/prebuilt/index.js";
import { ALLOWDUPS, UNIQUE, vv, type VVInfer, type VvSchema } from "../src/zod/index.js";

const OVERLOAD_ARGUMENTS_ID = Symbol("overload-arguments");
const FIELD_ARGUMENT_ID = Symbol("field-argument");
const MEMBER_NAME_ID = Symbol("member-name");
const RELATION_NAME_ID = Symbol("relation-name");
const ROOT_INVARIANT_ID = Symbol("class-details");
const SMALL_NAME_ID = Symbol("small-name");
const SMALL_ROOT_ID = Symbol("small-root");
const Origin = vv.enum(["scan", "ai", "user"]);
const ChangedAt = vv.enum(["unknown", "known"]).default("unknown");
const Pseudo = vv.enum(["+RO", "+RW", "+GET", "+SET", "+PROP", "+RET"]);
const ArgumentName = vv.union([CodingIdentifier, Pseudo]);

interface CompositeMapT extends Iterable<readonly [CodingIdentifier, CompositeT]> {
  readonly size: number;
  get(key: CodingIdentifier): CompositeT | undefined;
  has(key: CodingIdentifier): boolean;
  hasCanonical(key: string): boolean;
  entries(): IterableIterator<readonly [CodingIdentifier, CompositeT]>;
  toJSON(): object;
}
type CompositeT = CodingIdentifier | readonly CodingIdentifier[] | CompositeMapT;
let CompositeSchema: VvSchema<CompositeT, unknown>;
CompositeSchema = vv.lazy(() => vv.union([
  CodingIdentifier,
  vv.array(CodingIdentifier, { min: 1, max: 20 }, UNIQUE),
  vv.recordMap(CodingIdentifier, CompositeSchema, { min: 0, max: 100 }),
]));
const Argument = vv.object({ name: ArgumentName, type: CompositeSchema });
const Arguments = vv.array(Argument, { min: 0, max: 100 }, UNIQUE, argument => argument.name);
const OverloadBase = vv.object({ args: Arguments });
const OverloadInvariant = vv.invariant(OVERLOAD_ARGUMENTS_ID, (value: VVInfer<typeof OverloadBase>) => {
  const returns = value.args.map(argument => argument.name).filter(name => name === "+RET");
  return returns.length <= 1 && (returns.length === 0 || value.args[0]?.name === "+RET");
}, "return argument position");
const Overload = vv.refine(OverloadBase, OverloadInvariant);
const OneFieldArgument = vv.invariant(FIELD_ARGUMENT_ID, (value: VVInfer<typeof OverloadBase>) => value.args.length === 1 && Pseudo.safeParse(String(value.args[0]?.name)).success && value.args[0]?.name !== "+RET", "field argument");
const FieldOverload = vv.refine(Overload, OneFieldArgument);
const FieldMember = vv.object({ kind: vv.literal("field"), name: CodingIdentifier, overloads: vv.array(FieldOverload, { min: 1, max: 1 }, ALLOWDUPS) });
const MethodMember = vv.object({ kind: vv.literal("method"), name: CodingIdentifier, overloads: vv.array(Overload, { min: 0, max: 100 }, ALLOWDUPS) });
const CallableMember = vv.object({ kind: vv.literal("callable"), name: vv.literal(""), overloads: vv.array(Overload, { min: 1, max: 100 }, ALLOWDUPS) });
const Member = vv.union([FieldMember, MethodMember, CallableMember]);
const Relation = vv.object({ kind: vv.enum(["OWNS", "REF", "UNK"]), name: vv.union([CodingIdentifier, vv.literal("")]), member: vv.optional(CodingIdentifier), target: CodingIdentifier, many: vv.boolean() });
const Members = vv.array(Member, { min: 0, max: 100 }, UNIQUE, vv.invariantKey(MEMBER_NAME_ID, (member: VVInfer<typeof Member>) => member.name));
const Relations = vv.array(Relation, { min: 0, max: 100 }, UNIQUE, vv.invariantKey(RELATION_NAME_ID, (relation: VVInfer<typeof Relation>) => relation.name));
const RootBase = vv.object({
  name: CodingIdentifier,
  component: CodingIdentifier,
  state: vv.enum(["partial", "deleted", "delegate", "union", "alias", "module"]).optional(),
  aliasType: CompositeSchema.optional(),
  methods: Members,
  relations: Relations,
});
const RootInvariant = vv.invariant(ROOT_INVARIANT_ID, (value: VVInfer<typeof RootBase>) => {
  if (value.aliasType !== undefined && value.state !== "alias" && value.state !== "union") return false;
  if (value.state === "delegate") return value.methods.length === 1 && value.methods[0]?.kind === "callable" && value.methods[0].overloads.length > 0 && value.relations.length === 0;
  return value.methods.every(method => method.name.toString().length > 0 || method.overloads.length > 0);
}, "class details invariant");
const Domain = vv.refine(RootBase, RootInvariant);
const Stored = vv.augment(Domain, { targets: [".methods", ".methods.overloads", ".relations"], fields: { origin: Origin, changedAt: ChangedAt } });
const arg = (name: string, type: unknown = "Text") => ({ name, type });
const overload = (...args: ReturnType<typeof arg>[]) => ({ args });
const method = (name: string, overloads: ReturnType<typeof overload>[] = []) => ({ kind: "method", name, overloads });
const callable = (overloads: ReturnType<typeof overload>[] = [overload(arg("value"))]) => ({ kind: "callable", name: "", overloads });
const field = (name: string, pseudo = "+RO") => ({ kind: "field", name, overloads: [overload(arg(pseudo))] });
const relation = (name: string, target = "Target", many = false) => ({ kind: "REF", name, target, many });
const root = (patch: Record<string, unknown> = {}) => ({ name: "Thing", component: "Core", methods: [], relations: [], ...patch });
const storedNode = <const Value extends Record<string, unknown>>(value: Value, origin = "scan"): Value & { origin: string; changedAt: "unknown" } => ({ ...value, origin, changedAt: "unknown" });

describe("ClassDetails domain and stored schema integration (Batch H)", () => {
  it("H01 parses a named method and overload in domain and storage forms", () => {
    const raw = root({ methods: [method("run", [overload(arg("input"))])] });
    expect(Domain.parse(raw).methods).toHaveLength(1);
    expect(Stored.parse({ ...raw, methods: [storedNode({ ...method("run", [overload(arg("input"))]), overloads: [storedNode(overload(arg("input"))) ] })] })).toBeDefined();
  });
  it("H02 parses a valid field and requires member and overload metadata", () => {
    const raw = root({ methods: [field("value")] });
    expect(Domain.parse(raw).methods[0]?.kind).toBe("field");
    expect(Stored.parse({ ...raw, methods: [storedNode({ ...field("value"), overloads: [storedNode(overload(arg("+RO")))] })] })).toBeDefined();
  });
  it("H03 rejects fields with zero or two overloads", () => {
    const valid = root({ methods: [field("value")] });
    expect(Domain.safeParse(valid).success).toBe(true);
    expect(Domain.safeParse(root({ methods: [{ ...field("value"), overloads: [] }] })).success).toBe(false);
    expect(Domain.safeParse(root({ methods: [{ ...field("value"), overloads: [overload(arg("+RO")), overload(arg("+RW"))] }] })).success).toBe(false);
  });
  it("H04 rejects invalid field pseudo-argument counts and values", () => {
    const valid = root({ methods: [field("value")] });
    expect(Domain.safeParse(valid).success).toBe(true);
    expect(Domain.safeParse(root({ methods: [{ ...field("value"), overloads: [overload()] }] })).success).toBe(false);
    expect(Domain.safeParse(root({ methods: [{ ...field("value"), overloads: [overload(arg("+RO"), arg("+RW"))] }] })).success).toBe(false);
    expect(Domain.safeParse(root({ methods: [field("value", "+BAD")] })).success).toBe(false);
  });
  it("H05 accepts a callable with an empty name and one overload", () => {
    expect(Domain.parse(root({ methods: [callable()] })).methods[0]?.name).toBe("");
  });
  it("H06 rejects an empty-name callable with no overloads", () => {
    expect(Domain.safeParse(root({ methods: [callable([])] })).success).toBe(false);
  });
  it("H07 accepts a named method with no overloads", () => {
    expect(Domain.parse(root({ methods: [method("empty")] })).methods[0]?.overloads).toHaveLength(0);
  });
  it("H08 allows +RET only once at the first position", () => {
    expect(Domain.safeParse(root({ methods: [method("run", [overload(arg("+RET"), arg("input"))])] })).success).toBe(true);
    expect(Domain.safeParse(root({ methods: [method("run", [overload(arg("input"), arg("+RET"))])] })).success).toBe(false);
    expect(Domain.safeParse(root({ methods: [method("run", [overload(arg("+RET"), arg("+RET"))])] })).success).toBe(false);
  });
  it("H09 accepts one callable delegate with overloads and no relations", () => {
    expect(Domain.parse(root({ state: "delegate", methods: [callable()], relations: [] })).state).toBe("delegate");
  });
  it("H10 rejects delegates with no members", () => {
    expect(Domain.safeParse(root({ state: "delegate" })).success).toBe(false);
  });
  it("H11 rejects delegates with multiple members", () => {
    expect(Domain.safeParse(root({ state: "delegate", methods: [callable(), callable()] })).success).toBe(false);
  });
  it("H12 rejects delegates with only a named member", () => {
    expect(Domain.safeParse(root({ state: "delegate", methods: [method("run", [overload()])] })).success).toBe(false);
  });
  it("H13 rejects delegate relations", () => {
    expect(Domain.safeParse(root({ state: "delegate", methods: [callable()], relations: [relation("r")] })).success).toBe(false);
  });
  it("H14 accepts a non-delegate callable with nonempty overloads", () => {
    expect(Domain.parse(root({ methods: [callable([overload(arg("value"))])] })).methods).toHaveLength(1);
  });
  it("H15 allows aliasType for alias and union states", () => {
    const validAlias = root({ state: "alias", aliasType: "Target" });
    const validUnion = root({ state: "union", aliasType: ["One", "Two"] });
    expect(Domain.parse(validAlias).state).toBe("alias");
    expect(Domain.parse(validUnion).state).toBe("union");
  });
  it("H16 rejects aliasType for missing and unrelated states", () => {
    expect(Domain.safeParse(root({ aliasType: "Target" })).success).toBe(false);
    expect(Domain.safeParse(root({ state: "module", aliasType: "Target" })).success).toBe(false);
  });
  it("H17 rejects duplicate member names regardless of overload or origin", () => {
    const valid = root({ methods: [method("run", [overload()]), method("other", [overload(arg("x"))])] });
    expect(Domain.parse(valid).methods).toHaveLength(2);
    expect(Stored.safeParse({ ...valid, methods: [storedNode(method("run", [overload()])), storedNode(method("run", [overload(arg("x"))]), "ai")] }).success).toBe(false);
  });
  it("H18 rejects duplicate relation names regardless of target and origin", () => {
    expect(Domain.safeParse(root({ relations: [relation("r", "One"), relation("r", "Two")] })).success).toBe(false);
    expect(Stored.safeParse({ ...root(), relations: [storedNode(relation("r", "One")), storedNode(relation("r", "Two"), "ai")] }).success).toBe(false);
  });
  it("H19 rejects duplicate empty method or relation names", () => {
    expect(Domain.safeParse(root({ methods: [callable(), callable()] })).success).toBe(false);
    expect(Domain.safeParse(root({ relations: [relation(""), relation("")] })).success).toBe(false);
  });
  it("H20 requires metadata independently on members, overloads and relations", () => {
    const valid = root({ methods: [storedNode({ ...method("run", [storedNode(overload(arg("x")))]) })], relations: [storedNode(relation("r"))] });
    expect(Stored.safeParse(valid).success).toBe(true);
    expect(Stored.safeParse({ ...valid, methods: [method("run", [storedNode(overload(arg("x")))])]}).success).toBe(false);
    expect(Stored.safeParse({ ...valid, methods: [storedNode({ ...method("run"), overloads: [overload(arg("x"))] })]}).success).toBe(false);
    expect(Stored.safeParse({ ...valid, relations: [relation("r")]}).success).toBe(false);
  });
  it("H21 rejects malformed origin and changedAt metadata", () => {
    const member = storedNode({ ...method("run", [storedNode(overload(arg("x")))]) });
    expect(Stored.safeParse({ ...root(), methods: [{ ...member, origin: "robot" }] }).success).toBe(false);
    expect(Stored.safeParse({ ...root(), methods: [{ ...member, changedAt: "tomorrow" }] }).success).toBe(false);
  });
  it("H22 validates recursive composite values and nested map entries", () => {
    const valid = root({ methods: [method("run", [overload(arg("input", { Key: ["Nested"] }))])] });
    expect(Domain.parse(valid).methods).toHaveLength(1);
    expect(Domain.safeParse(root({ methods: [method("run", [overload(arg("input", { "bad key!": [""] }))])] })).success).toBe(false);
  });
  it("H23 does not augment argument or composite-type nodes", () => {
    const raw = root({ methods: [method("run", [overload(arg("input", ["Nested"]))])] });
    const stored = Stored.parse({ ...raw, methods: [storedNode({ ...method("run"), overloads: [storedNode(overload(arg("input", ["Nested"]))) ] })] });
    expect(stored.methods[0]?.overloads[0]?.args[0]?.type).not.toHaveProperty("origin");
    expect(stored.methods[0]?.overloads[0]?.args[0]).not.toHaveProperty("origin");
  });
  it("H24 retains relation many as a boolean through projection", () => {
    const raw = root({ relations: [relation("many", "Target", true), relation("single", "Other", false)] });
    const stored = Stored.parse({ ...raw, relations: raw.relations.map(item => storedNode(item)) });
    const projected = Stored.projectOriginal(stored);
    expect(projected.relations.map(item => item.many)).toEqual([true, false]);
    expect(JSON.parse(JSON.stringify(projected)).relations.map((item: { many: unknown }) => typeof item.many)).toEqual(["boolean", "boolean"]);
  });
  it("H25 projects to the exact ClassDetails domain type", () => {
    const stored = Stored.parse({ ...root(), methods: [storedNode(method("run", [storedNode(overload(arg("x")))]) )] });
    const domain: VVInfer<typeof Domain> = Stored.projectOriginal(stored);
    expect(domain.name).toBeInstanceOf(CodingIdentifier);
  });
  it("H26 projected JSON equals an independent domain parse", () => {
    const raw = root({ methods: [method("run", [overload(arg("x"))])], relations: [relation("uses", "Target", true)] });
    const stored = Stored.parse({ ...raw, methods: [storedNode(method("run", [storedNode(overload(arg("x")))]) )], relations: [storedNode(relation("uses", "Target", true))] });
    expect(JSON.stringify(Stored.projectOriginal(stored))).toBe(JSON.stringify(Domain.parse(raw)));
  });
  it("H27 does not rerun conversion or exposure during projection", () => {
    let checks = 0;
    const Counted = vv.refine(CompositeSchema, value => { checks += 1; return true; }, "counted");
    const Schema = vv.augment(vv.object({ item: vv.object({ value: Counted }) }), { targets: [".item"], fields: { origin: Origin } });
    const snapshot = Schema.parse({ item: { value: "Text", origin: "scan" } });
    const before = checks;
    Schema.projectOriginal(snapshot);
    expect(checks).toBe(before);
  });
  it("H28 enforces stricter shared base predicates without storage-specific validators", () => {
    const StrictBase = vv.refine(RootBase, value => value.name.toString() === "Allowed", "strict name");
    const StrictStored = vv.augment(StrictBase, { targets: [".methods", ".methods.overloads", ".relations"], fields: { origin: Origin, changedAt: ChangedAt } });
    expect(StrictBase.safeParse(root({ name: "Other" })).success).toBe(false);
    expect(StrictStored.safeParse({ ...root({ name: "Other" }), methods: [storedNode(method("run"))] }).success).toBe(false);
  });
  it("H29 derives changed array bounds and uniqueness from the domain schema", () => {
    const SmallMembers = vv.array(Member, { min: 0, max: 1 }, UNIQUE, vv.invariantKey(SMALL_NAME_ID, (item: VVInfer<typeof Member>) => item.name));
    const SmallRootBase = vv.object({ name: CodingIdentifier, component: CodingIdentifier, methods: SmallMembers, relations: Relations });
    const SmallDomain = vv.refine(SmallRootBase, vv.invariant(SMALL_ROOT_ID, (value: VVInfer<typeof SmallRootBase>) => value.methods.length <= 1, "methods"));
    const SmallStored = vv.augment(SmallDomain, { targets: [".methods", ".methods.overloads", ".relations"], fields: { origin: Origin, changedAt: ChangedAt } });
    expect(SmallMembers.safeParse([method("one"), method("two")]).success).toBe(false);
    expect(SmallDomain.safeParse(root({ methods: [method("one")] })).success).toBe(true);
    expect(SmallStored.safeParse({ ...root({ methods: [storedNode(method("one"))] }) }).success).toBe(true);
    expect(SmallStored.safeParse({ ...root({ methods: [storedNode(method("one")), storedNode(method("two"))] }) }).success).toBe(false);
  });
  it("H30 keeps original and independently augmented variants separate", () => {
    const RootStored = vv.augment(Domain, { targets: [".methods"], fields: { guid: vv.optional(CodingIdentifier) } });
    const MemberStored = Stored;
    expect(Domain.safeParse(root()).success).toBe(true);
    expect(RootStored.safeParse({ ...root(), methods: [{ ...method("run"), guid: "Id" }] }).success).toBe(true);
    expect(MemberStored.safeParse({ ...root(), methods: [storedNode({ ...method("run"), overloads: [storedNode(overload(arg("x")))] })] }).success).toBe(true);
  });
});
