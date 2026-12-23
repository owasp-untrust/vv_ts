import { describe, expect, it } from "vitest";
import { CodingIdentifier } from "../src/prebuilt/index.js";
import { ALLOWDUPS, vv, type InputT, type VVInfer } from "../src/zod/index.js";

const Origin = vv.enum(["scan", "ai", "user"] as const);
const Base = vv.object({ name: CodingIdentifier, nested: vv.object({ label: CodingIdentifier }) });
const Domain = vv.object({ member: Base, unrelated: Base });
const Stored = vv.augment(Domain, { targets: [".member"], fields: { origin: Origin } });
const raw = { member: { name: "Root", nested: { label: "Child" } }, unrelated: { name: "Other", nested: { label: "Untouched" } } };
const storedRaw = { ...raw, member: { ...raw.member, origin: "scan" as const } };

describe("path-based augmentation (Batch D)", () => {
  it("D01 leaves original schema parsing unchanged", () => {
    expect(Domain.parse(raw)).toEqual({ member: Base.parse(raw.member), unrelated: Base.parse(raw.unrelated) });
    expect(Domain.safeParse({ ...raw, member: { ...raw.member, name: "" } }).success).toBe(false);
  });
  it("D02 leaves serialization and disclosure unchanged at original locations", () => {
    expect(JSON.stringify(Domain.parse(raw))).toBe(JSON.stringify({ member: Base.parse(raw.member), unrelated: Base.parse(raw.unrelated) }));
  });
  it("D04 adds and validates required metadata at the root methods field", () => {
    const Methods = vv.object({ methods: vv.array(Base, { min: 0, max: 3 }, ALLOWDUPS) });
    const StoredMethods = vv.augment(Methods, { targets: [".methods"], fields: { origin: Origin } });
    expect(StoredMethods.parse({ methods: [{ ...raw.member, origin: "scan" }] })).toMatchObject({ methods: [{ origin: "scan" }] });
  });
  it("D05 rejects missing metadata", () => {
    expect(Stored.safeParse(storedRaw).success).toBe(true);
    expect(Stored.safeParse(raw).success).toBe(false);
  });
  it("D06 rejects invalid metadata with a useful path", () => {
    const result = Stored.safeParse({ ...raw, member: { ...raw.member, origin: "robot" } });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues.some((issue) => issue.path?.includes("origin") === true)).toBe(true);
  });
  it("D09 targets the configured field path only", () => {
    const parsed = Stored.parse(storedRaw);
    expect(parsed.member).toHaveProperty("origin", "scan");
    expect(parsed.unrelated).not.toHaveProperty("origin");
  });
  it("D10 applies one relative path to repeated object occurrences", () => {
    const Repeated = vv.object({ left: vv.object({ item: Base }), right: vv.object({ item: Base }) });
    const Targeted = vv.augment(Repeated, { targets: ["item"], fields: { origin: Origin } });
    expect(Targeted.parse({ left: { item: { ...raw.member, origin: "scan" } }, right: { item: { ...raw.member, origin: "ai" } } }))
      .toMatchObject({ left: { item: { origin: "scan" } }, right: { item: { origin: "ai" } } });
  });
  it("D11 uses exact case-sensitive field names", () => {
    const CaseDomain = vv.object({ member: Base, Member: Base });
    const Targeted = vv.augment(CaseDomain, { targets: [".member"], fields: { origin: Origin } });
    const parsed = Targeted.parse({ member: { ...raw.member, origin: "scan" }, Member: raw.unrelated });
    expect(parsed.member).toHaveProperty("origin", "scan");
    expect(parsed.Member).not.toHaveProperty("origin");
  });
  it("D12 applies distinct paths in one rule", () => {
    const Targeted = vv.augment(Domain, { targets: [".member", ".unrelated"], fields: { origin: Origin } });
    expect(Targeted.parse({ member: { ...raw.member, origin: "scan" }, unrelated: { ...raw.unrelated, origin: "ai" } }))
      .toMatchObject({ member: { origin: "scan" }, unrelated: { origin: "ai" } });
  });
  it("D13 rejects an unknown target path", () => {
    expect(() => vv.augment(Domain, { targets: [".missing"], fields: { origin: Origin } })).toThrow();
  });
  it("D14 rejects duplicate target paths", () => {
    expect(() => vv.augment(Domain, { targets: [".member", ".member"], fields: { origin: Origin } })).toThrow();
  });
  it("D15 rejects a metadata field collision", () => {
    expect(() => vv.augment(Domain, { targets: [".member"], fields: { name: vv.literal("replacement") } })).toThrow();
  });
  it("D16 rejects a collision in a nested branch", () => {
    const Nested = vv.object({ child: vv.object({ origin: vv.literal("existing") }) });
    expect(() => vv.augment(Nested, { targets: [".child"], fields: { origin: Origin } })).toThrow();
  });
  it("D17 leaves the original schema usable", () => {
    expect(Base.parse(raw.member)).toEqual({ name: expect.any(CodingIdentifier), nested: { label: expect.any(CodingIdentifier) } });
  });
  it("D18 independent augmentations do not contaminate the base or each other", () => {
    const OtherStored = vv.augment(Domain, { targets: [".member"], fields: { note: vv.literal("other") } });
    expect(Stored.safeParse(storedRaw).success).toBe(true);
    expect(OtherStored.safeParse({ ...raw, member: { ...raw.member, note: "other" } }).success).toBe(true);
    expect(Domain.safeParse(raw).success).toBe(true);
  });
  it("D19 retains optional absence and metadata defaults", () => {
    const WithDefaults = vv.augment(Domain, {
      targets: [".member"],
      fields: { optionalNote: vv.literal("x").optional(), changedAt: vv.enum(["unknown", "known"]).default("unknown") },
    });
    expect(WithDefaults.parse({ ...raw, member: { ...raw.member, changedAt: "unknown" } }).member).toMatchObject({ changedAt: "unknown" });
  });
  it("D20 validates nested metadata schemas", () => {
    const Metadata = vv.object({ origin: Origin, detail: vv.object({ source: vv.literal("device") }) });
    const WithMetadata = vv.augment(Domain, { targets: [".member"], fields: { metadata: Metadata } });
    expect(WithMetadata.parse({ ...raw, member: { ...raw.member, metadata: { origin: "scan", detail: { source: "device" } } } }).member.metadata.origin).toBe("scan");
  });
  it("D21 does not recursively augment a metadata schema", () => {
    const Metadata = vv.object({ methods: vv.object({ overloads: vv.array(vv.literal("run"), { min: 0, max: 2 }, ALLOWDUPS) }) });
    const WithMetadata = vv.augment(Domain, { targets: [".member"], fields: { metadata: Metadata } });
    const parsed = WithMetadata.parse({ ...raw, member: { ...raw.member, metadata: { methods: { overloads: ["run"] } } } });
    expect(parsed.member.metadata.methods).not.toHaveProperty("origin");
  });
  it("D22 rejects scalar terminal targets", () => {
    expect(() => vv.augment(vv.object({ scalar: vv.literal("scalar") }), { targets: [".scalar"], fields: { origin: Origin } })).toThrow();
  });
  it("D23 rejects unsupported non-object roots", () => {
    expect(() => vv.augment(vv.object({}), { targets: [".scalar"], fields: { origin: Origin } })).toThrow();
  });
  it("D24 preserves strict unknown-key handling", () => {
    expect(Domain.safeParse({ ...raw, extra: true }).success).toBe(false);
    expect(Stored.safeParse(storedRaw).success).toBe(true);
    expect(Stored.safeParse({ ...storedRaw, extra: true }).success).toBe(false);
  });
  it("D25 rejects prototype-sensitive metadata keys safely", () => {
    const fields: Record<string, typeof Origin> = {};
    Object.defineProperty(fields, "__proto__", { value: Origin, enumerable: true });
    expect(() => vv.augment(Domain, { targets: [".member"], fields })).toThrow();
    expect(Reflect.get(Object.prototype, "polluted")).toBeUndefined();
  });
  it("D26 targeting a refined object preserves original validation", () => {
    const Refined = vv.refine(Base, (value) => String(value.name) === "Root", "root");
    const RefinedDomain = vv.object({ member: Refined });
    const RefinedStored = vv.augment(RefinedDomain, { targets: [".member"], fields: { origin: Origin } });
    expect(RefinedStored.safeParse({ member: { ...raw.member, origin: "scan" } }).success).toBe(true);
    expect(RefinedStored.safeParse({ member: { name: "Other", nested: raw.member.nested, origin: "scan" } }).success).toBe(false);
  });
});

function augmentationTypeAssertions(): void {
  type StoredOutput = VVInfer<typeof Stored>;
  type StoredInput = InputT<typeof Stored>;
  const sameOutput: VVInfer<typeof Domain> = Stored.parse(storedRaw);
  const storedOutput: StoredOutput = Stored.parse(storedRaw);
  const storedInput: StoredInput = { ...raw, member: { ...raw.member, origin: "ai" } };
  const memberOrigin: StoredOutput["member"]["origin"] = "scan";
  // @ts-expect-error untargeted nested objects do not gain metadata
  const accidentalMetadata: string = storedOutput.unrelated.origin;
  // @ts-expect-error required metadata is part of the target input
  const missingOrigin: StoredInput = raw;
  // @ts-expect-error metadata input must match its schema
  const wrongOrigin: StoredInput = { ...raw, member: { ...raw.member, origin: "robot" } };
  void [sameOutput, storedOutput, storedInput, memberOrigin, accidentalMetadata, missingOrigin, wrongOrigin];
}
void augmentationTypeAssertions;
