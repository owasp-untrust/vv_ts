import { describe, expect, it } from "vitest";
import { CodingIdentifier } from "../src/prebuilt/index.js";
import { ALLOWDUPS, UNIQUE, vv } from "../src/zod/index.js";

const Origin = vv.enum(["scan", "user"] as const);
const Overload = vv.object({ signature: vv.literal("run") });
const Member = vv.object({
  name: vv.literal("member"),
  overloads: vv.array(Overload, { min: 0, max: 2 }, UNIQUE),
});
const Relation = vv.object({ name: vv.literal("relation") });

function member(origin?: "scan" | "user", overloadOrigin?: "scan" | "user", includeOverload = false) {
  return {
    name: "member" as const,
    overloads: overloadOrigin === undefined
      ? (includeOverload ? [{ signature: "run" as const }] : [])
      : [{ signature: "run" as const, origin: overloadOrigin }],
    ...(origin === undefined ? {} : { origin }),
  };
}

describe("path-based augmentation", () => {
  it("J01 targets matching field names at root and nested occurrences only", () => {
    const Domain = vv.object({
      methods: vv.array(Member, { min: 0, max: 2 }, UNIQUE),
      nested: vv.object({ methods: vv.array(Member, { min: 0, max: 2 }, UNIQUE) }),
      Methods: vv.array(Member, { min: 0, max: 2 }, UNIQUE),
      unrelated: vv.object({ overloads: vv.array(Overload, { min: 0, max: 2 }, UNIQUE) }),
    });
    const Stored = vv.augment(Domain, { targets: ["methods"], fields: { origin: Origin } });
    const parsed = Stored.parse({
      methods: [member("scan")],
      nested: { methods: [member("user")] },
      Methods: [member(undefined, undefined, true)],
      unrelated: { overloads: [{ signature: "run" }] },
    });
    expect(parsed).toMatchObject({
      methods: [{ origin: "scan" }],
      nested: { methods: [{ origin: "user" }] },
      Methods: [{ overloads: [{ signature: "run" }] }],
      unrelated: { overloads: [{ signature: "run" }] },
    });
    expect(() => Stored.parse({ methods: [member()], nested: { methods: [] }, Methods: [], unrelated: { overloads: [] } })).toThrow();
  });

  it("J02 applies an absolute path only at the root even when the same schema is reused below", () => {
    const Domain = vv.object({
      methods: vv.array(Member, { min: 0, max: 2 }, UNIQUE),
      nested: vv.object({ methods: vv.array(Member, { min: 0, max: 2 }, UNIQUE) }),
    });
    const Stored = vv.augment(Domain, { targets: [".methods"], fields: { origin: Origin } });
    const parsed = Stored.parse({ methods: [member("scan")], nested: { methods: [member()] } });
    expect(parsed).toMatchObject({ methods: [{ origin: "scan" }], nested: { methods: [{ name: "member" }] } });
  });

  it("J03 targets complete relative paths, not unrelated fields with the same terminal name", () => {
    const Domain = vv.object({
      methods: vv.array(Member, { min: 0, max: 2 }, UNIQUE),
      nested: vv.object({ methods: vv.array(Member, { min: 0, max: 2 }, UNIQUE) }),
      unrelated: vv.object({ overloads: vv.array(Overload, { min: 0, max: 2 }, UNIQUE) }),
    });
    const Stored = vv.augment(Domain, { targets: ["methods.overloads"], fields: { origin: Origin } });
    const parsed = Stored.parse({
      methods: [member(undefined, "scan")],
      nested: { methods: [member(undefined, "user")] },
      unrelated: { overloads: [{ signature: "run" }] },
    });
    expect(parsed).toMatchObject({
      methods: [{ overloads: [{ origin: "scan" }] }],
      nested: { methods: [{ overloads: [{ origin: "user" }] }] },
      unrelated: { overloads: [{ signature: "run" }] },
    });
  });

  it("J04 applies an absolute nested path only below root methods", () => {
    const Domain = vv.object({
      methods: vv.array(Member, { min: 0, max: 2 }, UNIQUE),
      nested: vv.object({ methods: vv.array(Member, { min: 0, max: 2 }, UNIQUE) }),
    });
    const Stored = vv.augment(Domain, { targets: [".methods.overloads"], fields: { origin: Origin } });
    const parsed = Stored.parse({ methods: [member(undefined, "scan")], nested: { methods: [member()] } });
    expect(parsed).toMatchObject({ methods: [{ overloads: [{ origin: "scan" }] }], nested: { methods: [{ name: "member" }] } });
  });

  it("J05 combines disjoint absolute paths in one rule", () => {
    const Domain = vv.object({
      methods: vv.array(Member, { min: 0, max: 2 }, UNIQUE),
      relations: vv.array(Relation, { min: 0, max: 2 }, UNIQUE),
    });
    const Stored = vv.augment(Domain, { targets: [".methods", ".methods.overloads", ".relations"], fields: { origin: Origin } });
    const parsed = Stored.parse({
      methods: [member("scan", "user")],
      relations: [{ name: "relation", origin: "scan" }],
    });
    expect(parsed).toMatchObject({
      methods: [{ origin: "scan", overloads: [{ origin: "user" }] }],
      relations: [{ origin: "scan" }],
    });
  });

  it("J06 targets a direct object field without augmenting its children", () => {
    const Domain = vv.object({ nested: vv.object({ methods: vv.array(Member, { min: 0, max: 2 }, UNIQUE) }) });
    const Stored = vv.augment(Domain, { targets: [".nested"], fields: { origin: Origin } });
    expect(Stored.parse({ nested: { origin: "scan", methods: [member()] } })).toMatchObject({
      nested: { origin: "scan", methods: [{ name: "member" }] },
    });
  });

  it("J07 treats nested arrays as transparent while targeting object elements", () => {
    const Domain = vv.object({ groups: vv.array(vv.array(Member, { min: 0, max: 2 }, ALLOWDUPS), { min: 0, max: 2 }, ALLOWDUPS) });
    const Stored = vv.augment(Domain, { targets: [".groups"], fields: { origin: Origin } });
    expect(Stored.parse({ groups: [[member("scan")], [member("user")]] })).toMatchObject({
      groups: [[{ origin: "scan" }], [{ origin: "user" }]],
    });
  });

  it("J08 follows record-map values without changing keys", () => {
    const Domain = vv.object({ lookup: vv.recordMap(CodingIdentifier, Member, { min: 0, max: 2 }) });
    const Stored = vv.augment(Domain, { targets: [".lookup"], fields: { origin: Origin } });
    expect(JSON.parse(JSON.stringify(Stored.parse({ lookup: { First: member("scan"), Second: member("user") } })))).toEqual({
      lookup: { First: { name: "member", overloads: [], origin: "scan" }, Second: { name: "member", overloads: [], origin: "user" } },
    });
  });

  it("K05 rejects duplicate target strings while its positive sibling exercises a real path", () => {
    const Domain = vv.object({ methods: vv.array(Member, { min: 0, max: 2 }, UNIQUE) });
    expect(() => vv.augment(Domain, { targets: [".methods", ".methods"], fields: { origin: Origin } })).toThrow();
    const Valid = vv.augment(Domain, { targets: [".methods"], fields: { origin: Origin } });
    expect(Valid.parse({ methods: [member("scan")] })).toMatchObject({ methods: [{ origin: "scan" }] });
  });

  it("K03 merges disjoint fields from separate rules that reach the same object", () => {
    const Domain = vv.object({ methods: vv.array(Member, { min: 0, max: 2 }, UNIQUE) });
    const Stored = vv.augment(Domain, [
      { targets: [".methods"], fields: { origin: Origin } },
      { targets: ["methods"], fields: { note: vv.literal("kept") } },
    ]);
    expect(Stored.parse({ methods: [{ ...member(), origin: "scan", note: "kept" }] })).toMatchObject({
      methods: [{ origin: "scan", note: "kept" }],
    });
  });

  it("K06 rejects overlapping target paths in one rule", () => {
    const Domain = vv.object({ methods: vv.array(Member, { min: 0, max: 2 }, UNIQUE), nested: vv.object({ methods: vv.array(Member, { min: 0, max: 2 }, UNIQUE) }) });
    expect(() => vv.augment(Domain, { targets: ["methods", ".methods"], fields: { origin: Origin } })).toThrow();
  });

  it("K10 rejects a field collision across rules at the same object", () => {
    const Domain = vv.object({ methods: vv.array(Member, { min: 0, max: 2 }, UNIQUE) });
    expect(() => vv.augment(Domain, [
      { targets: [".methods"], fields: { origin: Origin } },
      { targets: ["methods"], fields: { origin: vv.literal("other") } },
    ])).toThrow();
  });

  it("K16 resolves every rule against the original schema", () => {
    const Domain = vv.object({ methods: vv.array(Member, { min: 0, max: 2 }, UNIQUE) });
    expect(() => vv.augment(Domain, [
      { targets: [".methods"], fields: { extra: vv.object({ overloads: vv.array(Overload, { min: 0, max: 2 }, UNIQUE) }) } },
      { targets: [".methods.extra.overloads"], fields: { origin: Origin } },
    ])).toThrow();
  });

  it("J19 rejects empty and malformed path segments", () => {
    const Domain = vv.object({ methods: vv.array(Member, { min: 0, max: 2 }, UNIQUE) });
    for (const target of ["", ".", "..methods", "methods.", "methods..overloads", "methods. "]) {
      expect(() => vv.augment(Domain, { targets: [target], fields: { origin: Origin } })).toThrow();
    }
  });

  it("L07 projects all added fields away and returns the original domain shape", () => {
    const Domain = vv.object({ methods: vv.array(Member, { min: 0, max: 2 }, UNIQUE), relations: vv.array(Relation, { min: 0, max: 2 }, UNIQUE) });
    const Stored = vv.augment(Domain, [
      { targets: [".methods"], fields: { origin: Origin } },
      { targets: [".relations"], fields: { source: Origin } },
    ]);
    const original = { methods: [member()], relations: [{ name: "relation" as const }] };
    const stored = Stored.parse({ methods: [member("scan")], relations: [{ name: "relation", source: "user" }] });
    expect(Stored.projectOriginal(stored)).toEqual(Domain.parse(original));
  });
});
