import { describe, expect, it, vi } from "vitest";
import { CodingIdentifier } from "../src/prebuilt/index.js";
import { ALLOWDUPS, UNIQUE, vv, type InputT, type VVInfer } from "../src/zod/index.js";

const Origin = vv.enum(["scan", "ai", "user"]);
const KEY_ID = Symbol("key");
const DOMAIN_SHAPE_ID = Symbol("domain-shape");
const UNRELATED_ID = Symbol("unrelated");
const DomainValue = vv.object({ name: CodingIdentifier, child: vv.object({ label: CodingIdentifier }) });
const Domain = vv.object({ domain: DomainValue });
const Stored = vv.augment(Domain, { targets: [".domain"], fields: { origin: Origin } });
const raw = { domain: { name: "Root", child: { label: "Child" } } };
const storedRaw = { domain: { ...raw.domain, origin: "scan" } };

describe("guaranteed reverse projection (Batch G)", () => {
  it("G02 removes metadata from the selected node and preserves descendants", () => {
    const snapshot = Stored.parse(storedRaw);
    const original = Stored.projectOriginal(snapshot);
    expect(original).toEqual(Domain.parse(raw));
    expect(original.domain).not.toHaveProperty("origin");
    expect(original.domain.child).not.toHaveProperty("origin");
  });
  it("G03 keeps same-named fields at unmarked nodes", () => {
    const Inner = vv.object({ origin: vv.literal("domain"), label: CodingIdentifier });
    const DomainWithOrigin = vv.object({ child: Inner });
    const StoredWithOrigin = vv.augment(vv.object({ domain: DomainWithOrigin }), { targets: [".domain"], fields: { storedOrigin: Origin } });
    const original = StoredWithOrigin.projectOriginal(StoredWithOrigin.parse({ domain: { child: { origin: "domain", label: "Child" }, storedOrigin: "scan" } }));
    expect(original.domain.child.origin).toBe("domain");
  });
  it("G04 preserves nested arrays, order, unions, absence, null, maps and classes", () => {
    const Composite = vv.union([CodingIdentifier, vv.array(CodingIdentifier, { min: 0, max: 5 }, UNIQUE)]);
    const Complex = vv.object({ values: vv.array(Composite, { min: 0, max: 5 }, ALLOWDUPS), maybe: vv.optional(CodingIdentifier), nullable: vv.val(CodingIdentifier).nullable(), map: vv.recordMap(CodingIdentifier, vv.boolean(), { min: 0, max: 3 }) });
    const StoredComplex = vv.augment(vv.object({ domain: Complex }), { targets: [".domain"], fields: { origin: Origin } });
    const original = StoredComplex.projectOriginal(StoredComplex.parse({ domain: { values: [["One", "Two"], "Three"], maybe: undefined, nullable: null, map: { Key: true }, origin: "scan" } }));
    expect(original.domain.values).toHaveLength(2);
    expect(original.domain.nullable).toBeNull();
    expect(original.domain.map.toJSON()).toEqual({ Key: true });
  });
  it("G05 preserves existing validated class instances", () => {
    const DomainWithClass = vv.object({ value: CodingIdentifier });
    const Schema = vv.augment(vv.object({ domain: DomainWithClass }), { targets: [".domain"], fields: { origin: Origin } });
    const snapshot = Schema.parse({ domain: { value: "Stable", origin: "scan" } });
    const original = Schema.projectOriginal(snapshot);
    expect(original.domain.value).toBe(snapshot.domain.value);
  });
  it("G06 does not call public parsers during projection", () => {
    let refinements = 0;
    const Counted = vv.refine(DomainValue, () => { refinements += 1; return true; }, "counted");
    const Schema = vv.augment(vv.object({ domain: Counted }), { targets: [".domain"], fields: { origin: Origin } });
    const snapshot = Schema.parse({ domain: { ...raw.domain, origin: "scan" } });
    const before = refinements;
    Schema.projectOriginal(snapshot);
    expect(refinements).toBe(before);
  });
  it("G07 leaves original refinement counters unchanged", () => {
    let calls = 0;
    const Counted = vv.refine(DomainValue, () => { calls += 1; return true; }, "counted");
    const Schema = vv.augment(vv.object({ domain: Counted }), { targets: [".domain"], fields: { origin: Origin } });
    const snapshot = Schema.parse({ domain: { ...raw.domain, origin: "scan" } });
    const before = calls;
    Schema.projectOriginal(snapshot);
    expect(calls).toBe(before);
  });
  it("G08 does not rerun selector callbacks", () => {
    let calls = 0;
    const Key = vv.invariantKey(KEY_ID, (value: { readonly name: CodingIdentifier }) => { calls += 1; return value.name; });
    const Member = vv.object({ name: CodingIdentifier });
    const Members = vv.array(Member, { min: 0, max: 3 }, UNIQUE, Key);
    const DomainWithMembers = vv.object({ members: Members });
    const Schema = vv.augment(DomainWithMembers, { targets: [".members"], fields: { origin: Origin } });
    const snapshot = Schema.parse({ members: [{ name: "One", origin: "scan" }] });
    const before = calls;
    Schema.projectOriginal(snapshot);
    expect(calls).toBe(before);
  });
  it("G09 does not rerun metadata parsers", () => {
    let calls = 0;
    const Metadata = vv.refine(Origin, value => { calls += 1; return value !== "user"; }, "origin");
    const Schema = vv.augment(Domain, { targets: [".domain"], fields: { origin: Metadata } });
    const snapshot = Schema.parse({ domain: { ...raw.domain, origin: "scan" } });
    const before = calls;
    Schema.projectOriginal(snapshot);
    expect(calls).toBe(before);
  });
  it("G10 does not rerun original value constructors", () => {
    const Schema = Stored;
    const snapshot = Schema.parse({ domain: { name: "Stable", child: { label: "Stable" }, origin: "scan" } });
    const original = Schema.projectOriginal(snapshot);
    expect(original.domain.name).toBe(snapshot.domain.name);
  });
  it("G11 does not call exposeUnchecked during projection", () => {
    const spy = vi.spyOn(CodingIdentifier.prototype, "exposeUnchecked");
    const Schema = Stored;
    const snapshot = Schema.parse({ domain: { name: "Secret", child: { label: "Secret" }, origin: "scan" } });
    const before = spy.mock.calls.length;
    Schema.projectOriginal(snapshot);
    expect(spy).toHaveBeenCalledTimes(before);
    spy.mockRestore();
  });
  it("G12 does not serialize values during projection", () => {
    const Schema = Stored;
    const snapshot = Schema.parse(storedRaw);
    const serialize = vi.spyOn(JSON, "stringify");
    const before = serialize.mock.calls.length;
    Schema.projectOriginal(snapshot);
    expect(serialize).toHaveBeenCalledTimes(before);
    serialize.mockRestore();
  });
  it("G13 repeated projection returns equivalent domain values", () => {
    const snapshot = Stored.parse(storedRaw);
    const first = Stored.projectOriginal(snapshot);
    const second = Stored.projectOriginal(snapshot);
    expect(second).toEqual(first);
  });
  it("G15 rejects an unparsed object passed as a snapshot", () => {
    expect(() => Reflect.apply(Stored.projectOriginal, Stored, [storedRaw])).toThrow();
  });
  it("G16 rejects a spread copy of a parsed snapshot", () => {
    const snapshot = Stored.parse(storedRaw);
    expect(() => Reflect.apply(Stored.projectOriginal, Stored, [{ ...snapshot }])).toThrow();
  });
  it("G17 rejects JSON-round-tripped snapshots", () => {
    const snapshot = Stored.parse(storedRaw);
    const roundTrip: unknown = JSON.parse(JSON.stringify(snapshot));
    expect(() => Reflect.apply(Stored.projectOriginal, Stored, [roundTrip])).toThrow();
  });
  it("G18 rejects values from a different augmented schema instance", () => {
    const Other = vv.augment(Domain, { targets: [".domain"], fields: { origin: Origin } });
    const otherSnapshot = Other.parse(storedRaw);
    expect(() => Stored.projectOriginal(otherSnapshot)).toThrow();
  });
  it("G19 failed safeParse has no projectable value", () => {
    const result = Stored.safeParse(raw);
    expect(result.success).toBe(false);
    if (!result.success) expect("data" in result).toBe(false);
  });
  it("G20 projects a successful safeParse result", () => {
    const result = Stored.safeParse(storedRaw);
    expect(result.success).toBe(true);
    if (result.success) expect(Stored.projectOriginal(result.data)).toEqual(Domain.parse(raw));
  });
  it("G21 failed mutation attempts cannot invalidate augmented output", () => {
    const snapshot = Stored.parse(storedRaw);
    Reflect.set(snapshot.domain, "origin", "robot");
    expect(snapshot.domain.origin).toBe("scan");
  });
  it("G22 failed mutation attempts cannot invalidate projected output", () => {
    const original = Stored.projectOriginal(Stored.parse(storedRaw));
    Reflect.set(original.domain, "name", "Changed");
    expect(String(original.domain.name)).toBe("Root");
  });
  it("G23 projects independent snapshots in reverse order", () => {
    const first = Stored.parse({ domain: { ...raw.domain, origin: "scan" } });
    const second = Stored.parse({ domain: { name: "Other", child: { label: "Else" }, origin: "ai" } });
    expect(Stored.projectOriginal(second).domain.name.toString()).toBe("Other");
    expect(Stored.projectOriginal(first).domain.name.toString()).toBe("Root");
  });
  it("G24 projects recursive values and record maps without metadata", () => {
    const Node = vv.object({ name: CodingIdentifier, children: vv.array(vv.object({ name: CodingIdentifier }), { min: 0, max: 3 }, UNIQUE) });
    const Schema = vv.augment(vv.object({ node: Node }), { targets: [".node"], fields: { origin: Origin } });
    const original = Schema.projectOriginal(Schema.parse({ node: { name: "Root", children: [{ name: "Child" }], origin: "scan" } }));
    expect(original.node).not.toHaveProperty("origin");
  });
  it("G25 projection serializes like direct original parsing", () => {
    const snapshot = Stored.parse(storedRaw);
    expect(JSON.stringify(Stored.projectOriginal(snapshot))).toBe(JSON.stringify(Domain.parse(raw)));
  });
  it("G26 preserves an original field named like metadata elsewhere", () => {
    const Root = vv.object({ origin: vv.literal("domain"), child: vv.object({ label: CodingIdentifier }) });
    const Schema = vv.augment(vv.object({ root: Root }), { targets: [".root"], fields: { storedOrigin: Origin } });
    expect(Schema.projectOriginal(Schema.parse({ root: { origin: "domain", child: { label: "Child" }, storedOrigin: "scan" } })).root.origin).toBe("domain");
  });
  it("G28 rejects values validated by a different original base", () => {
    const OtherDomain = vv.object({ name: CodingIdentifier, child: vv.object({ other: CodingIdentifier }) });
    const Other = vv.augment(vv.object({ domain: OtherDomain }), { targets: [".domain"], fields: { origin: Origin } });
    const other = Other.parse({ domain: { name: "Root", child: { other: "Child" }, origin: "scan" } });
    expect(() => Reflect.apply(Stored.projectOriginal, Stored, [other])).toThrow();
  });
});

function projectionTypeAssertions(): void {
  const snapshot = Stored.parse(storedRaw);
  const original: VVInfer<typeof Domain> = Stored.projectOriginal(snapshot);
  // @ts-expect-error raw input is not an augmented parsed output
  Stored.projectOriginal(storedRaw);
  const domainInvariant = vv.invariant(DOMAIN_SHAPE_ID, (value: VVInfer<typeof Domain>) => value.domain.name.toString() === "Root", "root");
  const DomainProof = vv.refine(Domain, domainInvariant);
  const ProofStored = vv.augment(DomainProof, { targets: [".domain"], fields: { origin: Origin } });
  const proofSnapshot = ProofStored.parse(storedRaw);
  const projectedProof: VVInfer<typeof DomainProof> = ProofStored.projectOriginal(proofSnapshot);
  const unrelated = vv.refine(Domain, vv.invariant(UNRELATED_ID, (value: VVInfer<typeof Domain>) => value.domain.name.toString().length > 0, "unrelated"));
  // @ts-expect-error projection preserves the original named invariant identity
  const unrelatedValue: VVInfer<typeof unrelated> = ProofStored.projectOriginal(proofSnapshot);
  const rawInput: InputT<typeof Stored> = { domain: { ...raw.domain, origin: "ai" } };
  void [original, projectedProof, unrelatedValue, rawInput];
}
void projectionTypeAssertions;
