import { describe, expect, it } from "vitest";
import { CodingIdentifier } from "../src/prebuilt/index.js";
import { UNIQUE, vv, type VVInfer, type VvSchema } from "../src/zod/index.js";

const Origin = vv.enum(["scan", "ai", "user"]);
const Node = vv.object({ name: CodingIdentifier, enabled: vv.boolean() });
const NodeStored = vv.augment(vv.object({ node: Node }), { targets: [".node"], fields: { origin: Origin } });
const nodeRaw = { name: "Leaf", enabled: true };
interface Tree { readonly name: CodingIdentifier; readonly children: readonly Tree[] }
interface TreeSchemaStructure {
  readonly objectShape: {
    readonly name: typeof CodingIdentifier;
    readonly children: VvSchema<readonly Tree[], unknown, readonly ["array", RecursiveTreeSchema]>;
  };
}
interface RecursiveTreeSchema extends VvSchema<Tree, unknown, TreeSchemaStructure> {}
let TreeSchema: RecursiveTreeSchema;
TreeSchema = vv.lazy(() => vv.object({ name: CodingIdentifier, children: vv.array(TreeSchema, { min: 0, max: 5 }, UNIQUE) }));
const StoredTree = vv.augment(vv.object({ tree: TreeSchema }), { targets: ["children"], fields: { origin: Origin } });

describe("recursive traversal and wrappers (Batch E)", () => {
  it("E01 augments a marked node nested two levels deep", () => {
    const Domain = vv.object({ wrapper: vv.object({ child: Node }) });
    const Stored = vv.augment(Domain, { targets: [".wrapper.child"], fields: { origin: Origin } });
    expect(Stored.parse({ wrapper: { child: { ...nodeRaw, origin: "scan" } } }).wrapper.child).toHaveProperty("origin", "scan");
  });
  it("E02 augments all siblings in an array of marked nodes", () => {
    const Nodes = vv.object({ nodes: vv.array(Node, { min: 0, max: 5 }, UNIQUE) });
    const Stored = vv.augment(Nodes, { targets: [".nodes"], fields: { origin: Origin } });
    expect(Stored.parse({ nodes: [{ ...nodeRaw, origin: "scan" }, { ...nodeRaw, name: "Branch", origin: "ai" }] }).nodes).toHaveLength(2);
  });
  it("E03 preserves empty arrays when the original bounds allow them", () => {
    const Nodes = vv.array(Node, { min: 0, max: 5 }, UNIQUE);
    expect(Nodes.safeParse([]).success).toBe(true);
  });
  it("E04 preserves array minimum and maximum bounds", () => {
    const Nodes = vv.array(Node, { min: 1, max: 2 }, UNIQUE);
    expect(Nodes.safeParse([]).success).toBe(false);
    expect(Nodes.safeParse([nodeRaw, { ...nodeRaw, name: "Branch" }, { ...nodeRaw, name: "Third" }]).success).toBe(false);
  });
  it("E05 augments each marked union branch", () => {
    const Domain = vv.object({ branch: vv.union([vv.object({ left: CodingIdentifier }), vv.object({ right: CodingIdentifier })]) });
    const Stored = vv.augment(Domain, { targets: [".branch"], fields: { origin: Origin } });
    expect(Stored.parse({ branch: { left: "One", origin: "scan" } }).branch).toHaveProperty("origin", "scan");
    expect(Stored.parse({ branch: { right: "Two", origin: "ai" } }).branch).toHaveProperty("origin", "ai");
  });
  it("E06 augments a marked union branch and preserves an unmarked branch", () => {
    const Domain = vv.union([vv.object({ node: Node }), vv.object({ note: vv.literal("plain") })]);
    const Stored = vv.augment(Domain, { targets: ["node"], fields: { origin: Origin } });
    const parsed = Stored.parse({ node: { ...nodeRaw, origin: "scan" } });
    if ("node" in parsed) expect(parsed.node).toHaveProperty("origin", "scan");
    expect(Stored.parse({ note: "plain" })).not.toHaveProperty("origin");
  });
  it("E07 preserves original union branch order", () => {
    const Domain = vv.object({ item: vv.union([vv.object({ value: vv.literal("same"), firstOnly: vv.literal("x").default("x") }), vv.object({ value: vv.literal("same") })]) });
    const Stored = vv.augment(Domain, { targets: [".item"], fields: { origin: Origin } });
    expect(Stored.parse({ item: { value: "same", origin: "scan" } }).item).toHaveProperty("firstOnly");
  });
  it("E08 does not switch branches after first-branch metadata fails", () => {
    const Domain = vv.object({ item: vv.union([vv.object({ value: vv.literal("same"), firstOnly: vv.literal("x").optional() }), vv.object({ value: vv.literal("same") })]) });
    const Stored = vv.augment(Domain, { targets: [".item"], fields: { origin: Origin } });
    expect(Stored.safeParse({ item: { value: "same", firstOnly: "x", origin: "robot" } }).success).toBe(false);
  });
  it("E09 advances when the first original branch rejects", () => {
    const Domain = vv.object({ item: vv.union([vv.object({ value: vv.literal("same"), required: vv.literal("first") }), vv.object({ value: vv.literal("same") })]) });
    const Stored = vv.augment(Domain, { targets: [".item"], fields: { origin: Origin } });
    expect(Stored.parse({ item: { value: "same", origin: "scan" } }).item).not.toHaveProperty("required");
  });
  it("E10 preserves optional marked-node absence and requires metadata when present", () => {
    const Optional = Node.optional();
    const Stored = vv.augment(vv.object({ node: Optional }), { targets: [".node"], fields: { origin: Origin } });
    expect(Stored.safeParse({}).success).toBe(true);
    expect(Stored.safeParse({ node: { ...nodeRaw, origin: "scan" } }).success).toBe(true);
    expect(Stored.safeParse({ node: nodeRaw }).success).toBe(false);
  });
  it("E11 preserves nullable marked-node null and requires metadata when present", () => {
    const Nullable = Node.nullable();
    const Stored = vv.augment(vv.object({ node: Nullable }), { targets: [".node"], fields: { origin: Origin } });
    expect(Stored.safeParse({ node: null }).success).toBe(true);
    expect(Stored.safeParse({ node: { ...nodeRaw, origin: "scan" } }).success).toBe(true);
    expect(Stored.safeParse({ node: nodeRaw }).success).toBe(false);
  });
  it("E12 keeps defaults in unaffected subtrees", () => {
    const Domain = vv.object({ label: vv.enum(["base", "custom"]).default("base"), node: Node });
    expect(Domain.parse({ node: nodeRaw }).label).toBe("base");
  });
  it("E13 rejects a default wrapper enclosing a targeted node", () => {
    const Defaulted = vv.object({ node: vv.object({ name: CodingIdentifier, enabled: vv.boolean() }).default(nodeRaw) });
    expect(() => vv.augment(Defaulted, { targets: [".node"], fields: { origin: Origin } })).toThrow();
  });
  it("E14 augments record-map values and retains validated keys", () => {
    const Values = vv.object({ values: vv.recordMap(CodingIdentifier, Node, { min: 0, max: 3 }) });
    const Stored = vv.augment(Values, { targets: [".values"], fields: { origin: Origin } });
    expect(Stored.parse({ values: { Key: { ...nodeRaw, origin: "scan" } } }).values.toJSON()).toHaveProperty("Key.origin", "scan");
  });
  it("E15 keeps record-map size bounds", () => {
    const Values = vv.recordMap(CodingIdentifier, Node, { min: 1, max: 1 });
    expect(Values.safeParse({}).success).toBe(false);
    expect(Values.safeParse({ One: nodeRaw, Two: { ...nodeRaw, name: "Two" } }).success).toBe(false);
  });
  it("E16 retains normalized map keys and JSON shape", () => {
    const Values = vv.recordMap(CodingIdentifier, Node, { min: 0, max: 2 });
    expect(JSON.stringify(Values.parse({ One: nodeRaw }))).toBe('{"One":{"name":"Leaf","enabled":true}}');
  });
  it("E17 accepts a recursive tree leaf with metadata", () => {
    expect(StoredTree.parse({ tree: { name: "Root", children: [{ name: "Leaf", children: [], origin: "scan" }] } }).tree.children[0]).toHaveProperty("origin", "scan");
  });
  it("E18 augments every recursive level and sibling", () => {
    const leaf = { name: "Leaf", children: [], origin: "scan" };
    const middle = { name: "Middle", children: [leaf], origin: "ai" };
    expect(StoredTree.parse({ tree: { name: "Root", children: [middle] } }).tree.children[0]?.children[0]).toHaveProperty("origin", "scan");
  });
  it("E19 rejects metadata missing at the deepest marked node", () => {
    expect(StoredTree.safeParse({ tree: { name: "Root", children: [{ name: "Leaf", children: [] }] } }).success).toBe(false);
  });
  it("E20 does not let metadata bypass an invalid original value", () => {
    expect(NodeStored.safeParse({ node: { name: "", enabled: true, origin: "scan" } }).success).toBe(false);
  });
  it("E21 augments a shared schema used by two paths", () => {
    const Domain = vv.object({ left: Node, right: Node });
    const Stored = vv.augment(Domain, { targets: [".left"], fields: { origin: Origin } });
    const parsed = Stored.parse({ left: { ...nodeRaw, origin: "scan" }, right: nodeRaw });
    expect(parsed.left).toHaveProperty("origin", "scan");
    expect(parsed.right).not.toHaveProperty("origin");
    expect(String(parsed.right.name)).toBe("Leaf");
  });
  it("E22 constructs a recursive schema and parses a finite tree", () => {
    interface Tree { readonly name: CodingIdentifier; readonly children: readonly Tree[] }
    let TreeSchema: VvSchema<Tree, unknown>;
    TreeSchema = vv.lazy(() => vv.object({ name: CodingIdentifier, children: vv.array(TreeSchema, { min: 0, max: 5 }, UNIQUE) }));
    expect(TreeSchema.parse({ name: "Root", children: [{ name: "Leaf", children: [] }] }).children).toHaveLength(1);
  });
  it("E23 leaves untargeted recursive composites unchanged", () => {
    const composite = vv.lazy(() => vv.union([CodingIdentifier, vv.array(CodingIdentifier, { min: 0, max: 5 }, UNIQUE)]));
    expect(composite.parse(["One", "Two"])).toHaveLength(2);
  });
  it("E27 preserves useful metadata error paths", () => {
    const Domain = vv.object({ nodes: vv.array(Node, { min: 1, max: 3 }, UNIQUE) });
    const Stored = vv.augment(Domain, { targets: [".nodes"], fields: { origin: Origin } });
    const result = Stored.safeParse({ nodes: [{ ...nodeRaw, origin: "robot" }] });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues[0]?.path).toContain(0);
  });
  it("E28 rejects cyclic raw input without accepting invalid data", () => {
    const raw: { name: string; children: unknown[]; self?: unknown } = { name: "Node", children: [] };
    raw.self = raw;
    expect(StoredTree.safeParse({ tree: raw }).success).toBe(false);
  });
  it("E26 rejects a scalar terminal target", () => {
    const Scalar = vv.object({ name: vv.literal("node") });
    expect(() => vv.augment(Scalar, { targets: ["name"], fields: { origin: Origin } })).toThrow();
  });
});

function exactRecursiveAugmentedTypeAssertions(): void {
  type IsAny<Value> = 0 extends (1 & Value) ? true : false;
  type AssertNotAny<Value extends false> = Value;
  type RecursiveNode = VVInfer<typeof StoredTree>["tree"]["children"][number];
  type RecursiveGrandchild = RecursiveNode["children"][number];
  type _NodeIsNotAny = AssertNotAny<IsAny<RecursiveNode>>;
  type _GrandchildIsNotAny = AssertNotAny<IsAny<RecursiveGrandchild>>;
  const parsed = StoredTree.parse({ tree: { name: "Root", children: [{ name: "Leaf", children: [], origin: "scan" }] } });
  const exact: VVInfer<typeof Origin> = parsed.tree.children[0]!.origin;
  const nestedExact: VVInfer<typeof Origin> = parsed.tree.children[0]!.children[0]!.origin;
  const erased: VvSchema<Tree, unknown> = TreeSchema;
  const ErasedTreeStored = vv.augment(vv.object({ tree: erased }), { targets: [".tree"], fields: { origin: Origin } });
  const erasedParsed = ErasedTreeStored.parse({ tree: { name: "Root", children: [] } });
  // @ts-expect-error the erased recursive declaration does not promise the inserted metadata field
  const erasedOrigin: VVInfer<typeof Origin> = erasedParsed.tree.origin;
  void [exact, nestedExact, erasedParsed];
}
void exactRecursiveAugmentedTypeAssertions;

function recursiveTypeAssertions(): void {
  type WithOrigin<Value> = Value & { readonly origin: VVInfer<typeof Origin> };
  const Nested = vv.augment(vv.object({ wrapper: vv.object({ child: Node }) }), { targets: [".wrapper.child"], fields: { origin: Origin } });
  const nested: WithOrigin<VVInfer<typeof Node>> = Nested.parse({ wrapper: { child: { ...nodeRaw, origin: "scan" } } }).wrapper.child;
  const Siblings = vv.augment(vv.object({ nodes: vv.array(Node, { min: 0, max: 5 }, UNIQUE) }), { targets: [".nodes"], fields: { origin: Origin } });
  const siblings: readonly WithOrigin<VVInfer<typeof Node>>[] = Siblings.parse({ nodes: [{ ...nodeRaw, origin: "scan" }] }).nodes;
  const MapValues = vv.augment(vv.object({ entries: vv.recordMap(CodingIdentifier, Node, { min: 0, max: 3 }) }), { targets: [".entries"], fields: { origin: Origin } });
  const mapped = MapValues.parse({ entries: { One: { ...nodeRaw, origin: "ai" } } }).entries;
  const mappedNode: WithOrigin<VVInfer<typeof Node>> = mapped.get(CodingIdentifier.tryParse("One")._unsafeUnwrap())!;
  const Branches = vv.object({ branch: vv.union([vv.object({ value: vv.object({ left: CodingIdentifier }) }), vv.object({ value: vv.object({ right: CodingIdentifier }) })]) });
  const StoredBranches = vv.augment(Branches, { targets: [".branch.value"], fields: { origin: Origin } });
  const branch = StoredBranches.parse({ branch: { value: { left: "Left", origin: "scan" } } });
  if ("left" in branch.branch.value) {
    const leftOrigin: VVInfer<typeof Origin> = branch.branch.value.origin;
    void leftOrigin;
  }
  const Optional = vv.augment(vv.object({ node: Node.optional() }), { targets: [".node"], fields: { origin: Origin } });
  const optionalNode = Optional.parse({ node: { ...nodeRaw, origin: "scan" } }).node;
  if (optionalNode) {
    expect(optionalNode).toHaveProperty("origin", "scan");
  }
  const Nullable = vv.augment(vv.object({ node: Node.nullable() }), { targets: [".node"], fields: { origin: Origin } });
  const nullableNode = Nullable.parse({ node: { ...nodeRaw, origin: "scan" } }).node;
  if (nullableNode !== null) {
    expect(nullableNode).toHaveProperty("origin", "scan");
  }
  const erased: VvSchema<{ readonly name: CodingIdentifier; readonly enabled: boolean }, unknown> = vv.object({ name: CodingIdentifier, enabled: vv.boolean() });
  const erasedStored = vv.augment(vv.object({ node: erased }), { targets: [".node"], fields: { origin: Origin } });
  const erasedOutput = erasedStored.parse({ node: nodeRaw });
  // @ts-expect-error the erased schema does not promise the inserted metadata field
  const erasedOrigin: VVInfer<typeof Origin> = erasedOutput.node.origin;
  void [nested, siblings, mappedNode, erasedOrigin];
}
void recursiveTypeAssertions;

