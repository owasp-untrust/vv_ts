import { z } from "zod";
import { CodingIdentifier } from "./CodingIdentifier.js";
import { JsonMap } from "./JsonMap.js";
import { ALLOWDUPS, UNIQUE } from "./vvArray.js";
import { vv } from "./vv.js";

export const vv_CodingIdentifier = vv.val(CodingIdentifier);
export type CompositeTypeT = CodingIdentifier | CodingIdentifier[] | JsonMap<CodingIdentifier, CompositeTypeT>;
export const vv_CompositeType: z.ZodType<CompositeTypeT> = vv.lazy(() => vv.union([
  vv_CodingIdentifier,
  vv.array(vv_CodingIdentifier, { min: 1, max: 20 }, UNIQUE),
  vv.recordMap(CodingIdentifier, vv_CompositeType, { min: 0, max: 100 })
]));

export const vv_FieldType = vv.object({ arg: vv_CodingIdentifier, t: vv_CompositeType });
export type FieldType = z.output<typeof vv_FieldType>;
export const vv_MethodArguments = vv.array(vv_FieldType, { min: 0, max: 100 }, UNIQUE, field => field.arg);
export const vv_ClassMember = vv.object({ name: vv_CodingIdentifier, overloads: vv.array(vv_MethodArguments, { min: 1, max: 20 }, ALLOWDUPS) });
export type ClassMember = z.output<typeof vv_ClassMember>;
export const vv_ClassRelation = vv.object({ kind: vv.enum(["OWNS", "REF", "UNK"]), name: vv_CodingIdentifier, target: vv_CodingIdentifier, many: vv.boolean() });
export type ClassRelation = z.output<typeof vv_ClassRelation>;
export const vv_ClassDetails = vv.object({
  name: vv_CodingIdentifier,
  methods: vv.array(vv_ClassMember, { min: 0, max: 100 }, UNIQUE, method => method.name),
  relations: vv.array(vv_ClassRelation, { min: 0, max: 100 }, UNIQUE, relation => relation.name),
  isPartial: vv.boolean()
});
export type ClassDetails = z.output<typeof vv_ClassDetails>;
