import { describe, expect, it } from "vitest";
import { CodingIdentifier } from "../src/prebuilt/index.js";
import { ALLOWDUPS, UNIQUE, vv, type VvSchema } from "../src/zod/index.js";

const Origin = vv.enum(["scan", "user"] as const);
const Item = vv.object({ name: CodingIdentifier, overloads: vv.array(vv.literal("run"), { min: 0, max: 2 }, ALLOWDUPS) });
function rawItem(name = "Member") { return { name, overloads: [] as "run"[] }; }

describe("path augmentation edge cases", () => {
  it("J08 applies an absolute root target", () => {
    const Stored = vv.augment(Item, { targets: ["."], fields: { origin: Origin } });
    expect(Stored.parse({ ...rawItem(), origin: "scan" })).toMatchObject({ origin: "scan" });
    expect(Stored.projectOriginal(Stored.parse({ ...rawItem(), origin: "user" }))).toEqual(Item.parse(rawItem()));
  });

  it("J09 augments each object alternative at a terminal union", () => {
    const Domain = vv.object({ member: vv.union([vv.object({ kind: vv.literal("first"), name: CodingIdentifier }), vv.object({ kind: vv.literal("second"), label: CodingIdentifier })]) });
    const Stored = vv.augment(Domain, { targets: [".member"], fields: { origin: Origin } });
    expect(Stored.parse({ member: { kind: "first", name: "One", origin: "scan" } })).toMatchObject({ member: { origin: "scan" } });
    expect(Stored.parse({ member: { kind: "second", label: "Two", origin: "user" } })).toMatchObject({ member: { origin: "user" } });
  });

  it("J10 allows a missing path in one union branch", () => {
    const WithPath = vv.object({ member: vv.object({ overloads: vv.array(vv.object({ name: CodingIdentifier }), { min: 0, max: 2 }, ALLOWDUPS) }) });
    const WithoutPath = vv.object({ member: vv.object({ label: CodingIdentifier }) });
    const Stored = vv.augment(vv.union([WithPath, WithoutPath]), { targets: ["member.overloads"], fields: { origin: Origin } });
    expect(Stored.parse({ member: { overloads: [{ name: "One", origin: "scan" }] } })).toMatchObject({ member: { overloads: [{ origin: "scan" }] } });
    expect(Stored.parse({ member: { label: "Plain" } })).toMatchObject({ member: { label: expect.any(CodingIdentifier) } });
  });

  it("J11 keeps optional absence and nullable null", () => {
    const Domain = vv.object({ optional: Item.optional(), nullable: Item.nullable() });
    const Stored = vv.augment(Domain, { targets: [".optional", ".nullable"], fields: { origin: Origin } });
    expect(Stored.parse({ nullable: null })).toMatchObject({ nullable: null });
    expect(Stored.parse({ optional: { ...rawItem(), origin: "scan" }, nullable: { ...rawItem(), origin: "user" } })).toMatchObject({ optional: { origin: "scan" }, nullable: { origin: "user" } });
    expect(Stored.safeParse({ optional: rawItem(), nullable: null }).success).toBe(false);
  });

  it("J12 applies a relative target recursively at each object depth", () => {
    interface Tree { readonly children: readonly Tree[]; readonly methods: readonly { readonly name: CodingIdentifier; readonly overloads: readonly "run"[] }[] }
    let TreeSchema: VvSchema<Tree, unknown>;
    TreeSchema = vv.lazy(() => vv.object({
      children: vv.array(TreeSchema, { min: 0, max: 4 }, ALLOWDUPS),
      methods: vv.array(Item, { min: 0, max: 4 }, ALLOWDUPS),
    }));
    const Stored = vv.augment(TreeSchema, { targets: ["methods"], fields: { origin: Origin } });
    expect(Stored.parse({ methods: [{ ...rawItem(), origin: "scan" }], children: [{ methods: [{ ...rawItem(), origin: "user" }], children: [] }] }))
      .toMatchObject({ children: [{ methods: [{ origin: "user" }] }] });
  });

  it("J13 applies an absolute path at one recursive depth only", () => {
    interface Tree { readonly children: readonly Tree[]; readonly methods: readonly { readonly name: CodingIdentifier; readonly overloads: readonly "run"[] }[] }
    let TreeSchema: VvSchema<Tree, unknown>;
    TreeSchema = vv.lazy(() => vv.object({
      children: vv.array(TreeSchema, { min: 0, max: 4 }, ALLOWDUPS),
      methods: vv.array(Item, { min: 0, max: 4 }, ALLOWDUPS),
    }));
    const Stored = vv.augment(TreeSchema, { targets: [".children.methods"], fields: { origin: Origin } });
    const parsed = Stored.parse({
      methods: [rawItem()],
      children: [{ methods: [{ ...rawItem(), origin: "scan" }], children: [{ methods: [rawItem()], children: [] }] }],
    }) as { readonly methods: readonly unknown[]; readonly children: readonly [{ readonly methods: readonly unknown[]; readonly children: readonly [{ readonly methods: readonly unknown[] }] }] };
    expect(parsed.methods[0]).not.toHaveProperty("origin");
    expect(parsed.children[0].methods[0]).toHaveProperty("origin", "scan");
    expect(parsed.children[0].children[0].methods[0]).not.toHaveProperty("origin");
  });

  it("J16-J18 rejects unknown, missing absolute and disconnected paths", () => {
    const Domain = vv.object({ nested: vv.object({ methods: vv.array(Item, { min: 0, max: 2 }, ALLOWDUPS) }) });
    expect(() => vv.augment(Domain, { targets: ["missing"], fields: { origin: Origin } })).toThrow();
    expect(() => vv.augment(Domain, { targets: [".methods"], fields: { origin: Origin } })).toThrow();
    const Disconnected = vv.object({ methods: vv.object({ nested: vv.object({ overloads: Item }) }) });
    expect(() => vv.augment(Disconnected, { targets: ["methods.overloads"], fields: { origin: Origin } })).toThrow();
  });

  it("J20-J21 rejects scalar and mixed object/scalar target outputs", () => {
    expect(() => vv.augment(vv.object({ scalar: vv.array(vv.literal("x"), { min: 0, max: 2 }, ALLOWDUPS) }), { targets: [".scalar"], fields: { origin: Origin } })).toThrow();
    const Mixed = vv.object({ member: vv.union([Item, vv.literal("scalar")]) });
    expect(() => vv.augment(Mixed, { targets: [".member"], fields: { origin: Origin } })).toThrow();
    const Both = vv.object({ nested: vv.object({ value: Item }), value: vv.literal("scalar") });
    expect(() => vv.augment(Both, { targets: ["value"], fields: { origin: Origin } })).toThrow();
  });

  it("J22 rejects defaults enclosing a target", () => {
    const Domain = vv.object({ item: Item.default(rawItem()) });
    expect(() => vv.augment(Domain, { targets: [".item"], fields: { origin: Origin } })).toThrow();
  });

  it("J24 accepts exact non-ASCII field paths", () => {
    const Domain = vv.object({ méthodes: vv.array(Item, { min: 0, max: 2 }, ALLOWDUPS), methodsExtra: vv.array(Item, { min: 0, max: 2 }, ALLOWDUPS) });
    const Stored = vv.augment(Domain, { targets: [".méthodes"], fields: { origin: Origin } });
    expect(Stored.parse({ méthodes: [{ ...rawItem(), origin: "scan" }], methodsExtra: [rawItem()] })).toMatchObject({ méthodes: [{ origin: "scan" }] });
  });

  it("K07 and K11 rejects overlapping target paths", () => {
    const Domain = vv.object({ methods: vv.array(Item, { min: 0, max: 2 }, ALLOWDUPS) });
    expect(() => vv.augment(Domain, { targets: ["methods.overloads", ".methods.overloads"], fields: { origin: Origin } })).toThrow();
    expect(() => vv.augment(Domain, [
      { targets: [".methods"], fields: { origin: Origin } },
      { targets: ["methods"], fields: { origin: vv.literal("other") } },
    ])).toThrow();
  });

  it("K12-K13 rejects same-location conflicts but permits disjoint occurrences", () => {
    const Domain = vv.object({ left: Item, right: Item });
    expect(() => vv.augment(Domain, [
      { targets: [".left"], fields: { origin: Origin } },
      { targets: [".left"], fields: { origin: vv.literal("other") } },
    ])).toThrow();
    const Stored = vv.augment(Domain, [
      { targets: [".left"], fields: { origin: Origin } },
      { targets: [".right"], fields: { origin: Origin } },
    ]);
    expect(Stored.parse({ left: { ...rawItem(), origin: "scan" }, right: { ...rawItem(), origin: "user" } })).toMatchObject({ left: { origin: "scan" }, right: { origin: "user" } });
  });

  it("K15 detects collisions in unselected union branches", () => {
    const Domain = vv.object({ member: vv.union([Item, vv.object({ name: CodingIdentifier, origin: vv.literal("old") })]) });
    expect(() => vv.augment(Domain, { targets: [".member"], fields: { origin: Origin } })).toThrow();
  });

  it("K17 failed construction leaves earlier schemas and the base usable", () => {
    const Domain = vv.object({ member: Item });
    const First = vv.augment(Domain, { targets: [".member"], fields: { origin: Origin } });
    expect(() => vv.augment(Domain, [
      { targets: [".member"], fields: { origin: Origin } },
      { targets: [".member"], fields: { origin: vv.literal("other") } },
    ])).toThrow();
    expect(First.parse({ member: { ...rawItem(), origin: "scan" } })).toMatchObject({ member: { origin: "scan" } });
    expect(Domain.parse({ member: rawItem() })).toHaveProperty("member.name");
  });

  it("K18 rejects empty rules, targets and fields", () => {
    const Domain = vv.object({ member: Item });
    expect(() => vv.augment(Domain, [])).toThrow();
    expect(() => vv.augment(Domain, { targets: [], fields: { origin: Origin } })).toThrow();
    expect(() => vv.augment(Domain, { targets: [".member"], fields: {} })).toThrow();
  });

  it("K20 keeps optional and defaulted metadata behavior", () => {
    const Domain = vv.object({ member: Item });
    const Stored = vv.augment(Domain, { targets: [".member"], fields: { note: vv.literal("optional").optional(), changedAt: vv.literal("now").default("now") } });
    expect(Stored.parse({ member: { ...rawItem(), changedAt: "now" } })).toMatchObject({ member: { changedAt: "now" } });
    expect(Stored.safeParse({ member: { ...rawItem(), changedAt: "wrong" } }).success).toBe(false);
  });
});
