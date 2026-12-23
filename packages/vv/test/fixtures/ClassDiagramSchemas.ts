import { CodingIdentifier } from "../../src/prebuilt/CodingIdentifier.js";
import { JsonMap } from "../../src/zod/JsonMap.js";
import { ALLOWDUPS, UNIQUE } from "../../src/zod/vvArray.js";
import { vv, type VVInfer, type VvSchema } from "../../src/zod/vv.js";

export const vv_CodingIdentifier = vv.val(CodingIdentifier);
export interface CompositeMapT extends Iterable<readonly [CodingIdentifier, CompositeTypeT]> {
  readonly size: number;
  get(key: CodingIdentifier): CompositeTypeT | undefined;
  has(key: CodingIdentifier): boolean;
  hasCanonical(key: string): boolean;
  entries(): IterableIterator<readonly [CodingIdentifier, CompositeTypeT]>;
  toJSON(): object;
}
export type CompositeTypeT = CodingIdentifier | readonly CodingIdentifier[] | CompositeMapT;
export const vv_CompositeType: VvSchema<CompositeTypeT, unknown> = vv.lazy(() => vv.union([
  vv_CodingIdentifier,
  vv.array(CodingIdentifier, { min: 1, max: 20 }, UNIQUE),
  vv.recordMap(CodingIdentifier, vv_CompositeType, { min: 0, max: 100 })
]));

export const vv_FieldType = vv.object({ arg: CodingIdentifier, t: vv_CompositeType });
export type FieldType = VVInfer<typeof vv_FieldType>;
export const vv_MethodArguments = vv.array(vv_FieldType, { min: 0, max: 100 }, UNIQUE, field => field.arg);
export const vv_ClassMember = vv.object({ name: CodingIdentifier, overloads: vv.array(vv_MethodArguments, { min: 1, max: 20 }, ALLOWDUPS) });
export type ClassMember = VVInfer<typeof vv_ClassMember>;
export const vv_ClassRelation = vv.object({ kind: vv.enum(["OWNS", "REF", "UNK"]), name: CodingIdentifier, target: CodingIdentifier, many: vv.boolean() });
export type ClassRelation = VVInfer<typeof vv_ClassRelation>;
export const vv_ClassDetails = vv.object({
  name: CodingIdentifier,
  methods: vv.array(vv_ClassMember, { min: 0, max: 100 }, UNIQUE, method => method.name),
  relations: vv.array(vv_ClassRelation, { min: 0, max: 100 }, UNIQUE, relation => relation.name),
  isPartial: vv.boolean()
});
export type ClassDetails = VVInfer<typeof vv_ClassDetails>;
