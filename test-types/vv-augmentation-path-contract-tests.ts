import { CodingIdentifier } from "../packages/vv/src/prebuilt/index.js";
import { ALLOWDUPS, UNIQUE, vv, type InputT, type VVInfer } from "../packages/vv/src/zod/index.js";

const Origin = vv.enum(["scan", "user"] as const);
const Member = vv.object({ name: CodingIdentifier, overloads: vv.array(vv.object({ signature: vv.literal("run") }), { min: 0, max: 2 }, ALLOWDUPS) });
const Domain = vv.object({
  methods: vv.array(Member, { min: 0, max: 2 }, UNIQUE),
  nested: vv.object({ methods: vv.array(Member, { min: 0, max: 2 }, UNIQUE) }),
  unrelated: vv.object({ overloads: vv.array(vv.object({ signature: vv.literal("run") }), { min: 0, max: 2 }, ALLOWDUPS) }),
});

const Stored = vv.augment(Domain, { targets: ["methods"], fields: { origin: Origin } });
type StoredOutput = VVInfer<typeof Stored>;
type StoredInput = InputT<typeof Stored>;
const rootOrigin: StoredOutput["methods"][number]["origin"] = "scan";
const nestedOrigin: StoredOutput["nested"]["methods"][number]["origin"] = "user";
const input: StoredInput = {
  methods: [{ name: "Member", overloads: [], origin: "scan" }],
  nested: { methods: [{ name: "Member", overloads: [], origin: "user" }] },
  unrelated: { overloads: [] },
};
// @ts-expect-error unrelated paths do not acquire metadata
const unrelatedOrigin: StoredOutput["unrelated"]["overloads"][number]["origin"] = "scan";
// @ts-expect-error the input still needs metadata at every relative methods occurrence
const missingNestedOrigin: StoredInput = { ...input, nested: { methods: [{ name: "Member", overloads: [] }] } };
// @ts-expect-error metadata input must use the exact field input type
const invalidOrigin: StoredInput = { ...input, methods: [{ name: "Member", overloads: [], origin: "other" }] };

const OneRule = vv.augment(Domain, { targets: [".methods"], fields: { origin: Origin } });
const RuleArray = vv.augment(Domain, [{ targets: [".methods"], fields: { origin: Origin } }]);
const oneRuleValue: VVInfer<typeof OneRule> = OneRule.parse({ methods: [{ name: "Member", overloads: [], origin: "scan" }], nested: { methods: [] }, unrelated: { overloads: [] } });
const ruleArrayValue: VVInfer<typeof RuleArray> = RuleArray.parse({ methods: [{ name: "Member", overloads: [], origin: "scan" }], nested: { methods: [] }, unrelated: { overloads: [] } });
const sameOutput: VVInfer<typeof OneRule> = ruleArrayValue;
const differentOutput: VVInfer<typeof RuleArray> = oneRuleValue;
const dynamicTargets: string[] = [".methods"];
// @ts-expect-error widened target strings cannot promise an exact augmented output type
vv.augment(Domain, { targets: dynamicTargets, fields: { origin: Origin } });
const dynamicRules: { readonly targets: string[]; readonly fields: { readonly origin: typeof Origin } }[] = [
  { targets: [".methods"], fields: { origin: Origin } },
];
// @ts-expect-error widened rule targets cannot promise an exact augmented output type
vv.augment(Domain, dynamicRules);

const Multi = vv.augment(Domain, [
  { targets: [".methods"], fields: { origin: Origin } },
  { targets: ["methods"], fields: { note: vv.literal("kept") } },
]);
type MultiOutput = VVInfer<typeof Multi>;
const bothFields: MultiOutput["methods"][number] = Multi.parse({ methods: [{ name: "Member", overloads: [], origin: "scan", note: "kept" }], nested: { methods: [{ name: "Member", overloads: [], note: "kept" }] }, unrelated: { overloads: [] } }).methods[0]!;
const relativeNote: MultiOutput["nested"]["methods"][number]["note"] = "kept";
// @ts-expect-error unrelated object paths do not acquire metadata
const noNote: MultiOutput["unrelated"]["overloads"][number]["note"] = "kept";

void [rootOrigin, nestedOrigin, input, unrelatedOrigin, missingNestedOrigin, invalidOrigin, sameOutput, differentOutput, dynamicTargets, dynamicRules, bothFields, relativeNote, noNote];
