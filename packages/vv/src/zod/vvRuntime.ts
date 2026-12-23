import { z } from "zod";
import type { RecordMapBounds } from "./ZodAdapter.js";
import type { ArrayBoundsT, DuplicatePolicyT } from "./vvArray.js";
import type { ValidatedValueFactory, VvEntryT, VvSafeParseResultT, VvSchema, VvFactoryT } from "./vvTypes.js";
import { VV_SCHEMA_BRAND } from "./vvTypes.js";

const VV_ZOD_SCHEMAS: WeakSet<object> = new WeakSet<object>();
const VV_ZOD_SCHEMA_PROXIES: WeakMap<object, VvSchema<unknown, unknown>> = new WeakMap<object, VvSchema<unknown, unknown>>();
const VV_SCHEMA_ZOD: WeakMap<object, z.ZodType> = new WeakMap<object, z.ZodType>();
export type RuntimeSchemaNode =
  | { readonly kind: "object"; readonly shape: Record<string, VvEntryT> }
  | { readonly kind: "augmented"; readonly inner: RuntimeSchemaInfo; readonly fields: Readonly<Record<string, VvEntryT>> }
  | { readonly kind: "enum"; readonly values: readonly unknown[] }
  | { readonly kind: "factory"; readonly factory: object }
  | { readonly kind: "exposed"; readonly inner: VvSchema<unknown, any, any> }
  | { readonly kind: "array"; readonly item: VvEntryT; readonly bounds: ArrayBoundsT; readonly policy: DuplicatePolicyT<unknown>; readonly selectorIdentity?: symbol | ((value: unknown) => unknown) }
  | { readonly kind: "map"; readonly key: VvFactoryT | string; readonly value: VvEntryT; readonly bounds: RecordMapBounds }
  | { readonly kind: "union"; readonly members: readonly VvEntryT[] }
  | { readonly kind: "optional" | "nullable" | "default"; readonly inner: VvSchema<unknown, any, any>; readonly defaultValue?: unknown }
  | { readonly kind: "refine"; readonly inner: VvSchema<unknown, any, any>; readonly predicate: (value: unknown) => boolean; readonly message: string; readonly proofIdentity: symbol | object }
  | { readonly kind: "lazy"; readonly get: () => VvSchema<unknown, any, any> }
  | { readonly kind: "leaf" };
export interface RuntimeSchemaInfo {
  readonly node: RuntimeSchemaNode;
}
const VV_RUNTIME_INFO: WeakMap<object, RuntimeSchemaInfo> = new WeakMap<object, RuntimeSchemaInfo>();
const VV_OUTPUT_EVIDENCE: WeakMap<object, RuntimeSchemaInfo> = new WeakMap<object, RuntimeSchemaInfo>();

export function recordOutputEvidence(value: unknown, info: RuntimeSchemaInfo): void {
  if (typeof value === "object" && value !== null && Object.isFrozen(value)) VV_OUTPUT_EVIDENCE.set(value, info);
}

export function outputEvidenceOf(value: object): RuntimeSchemaInfo | undefined {
  return VV_OUTPUT_EVIDENCE.get(value);
}
/** Returns true only for schemas created through the VV Zod facade. */
export function isVvZodSchema(schema: unknown): schema is VvSchema<unknown, unknown> {
  return ((typeof schema === "object" && Boolean(schema)) || typeof schema === "function") && VV_ZOD_SCHEMAS.has(schema as object);
}

// TODO: replace VVSchema interface with a class.
export interface ObjectSchemaApi {
  is(value: unknown): boolean;
  extend?(shape: Record<string, VvEntryT>): unknown;
}

export function wrap<Output, Input = unknown>(
  schema: z.ZodType<Output, Input>,
  objectApi?: ObjectSchemaApi,
  runtimeInfo?: RuntimeSchemaInfo,
  projectOriginal?: (snapshot: unknown) => unknown
): VvSchema<Output, Input> {
  const existing: VvSchema<unknown, unknown> | undefined = runtimeInfo ? undefined : VV_ZOD_SCHEMA_PROXIES.get(schema);
  const currentInfo: RuntimeSchemaInfo = runtimeInfo ?? { node: { kind: "leaf" } };
  if (existing) return existing as VvSchema<Output, Input>;
  const facade: Record<string | symbol, unknown> = {
    [VV_SCHEMA_BRAND]: true as const,
    parse: (input: Input): Output => schema.parse(input),
    safeParse: (input: Input): VvSafeParseResultT<Output> => schema.safeParse(input) as VvSafeParseResultT<Output>,
    optional: (): VvSchema<Output | undefined, Input | undefined> => wrap(schema.optional(), undefined, { node: { kind: "optional", inner: facade as unknown as VvSchema<unknown, any, any> } }),
    // UNTRUST-ALLOW-NULLISH: The nullable method must preserve null as a valid input and output because callers use this public schema API to model optional domain values that explicitly accept null.
    nullable: (): VvSchema<Output | null, Input | null> => wrap(schema.nullable(), undefined, { node: { kind: "nullable", inner: facade as unknown as VvSchema<unknown, any, any> } }),
    default: (value: Exclude<Input, undefined>): VvSchema<Output, Input | undefined> => wrap(schema.prefault(value as never), undefined, { node: { kind: "default", inner: facade as unknown as VvSchema<unknown, any, any>, defaultValue: value } }),
    "~standard": schema["~standard"],
  };
  if (objectApi) {
    facade.is = objectApi.is;
    if (objectApi.extend) facade.extend = objectApi.extend;
  }
  if (projectOriginal) facade.projectOriginal = projectOriginal;
  Object.freeze(facade);
  VV_ZOD_SCHEMAS.add(facade as object);
  if (!runtimeInfo) VV_ZOD_SCHEMA_PROXIES.set(schema, facade as unknown as VvSchema<unknown, unknown>);
  VV_SCHEMA_ZOD.set(facade as object, schema as z.ZodType);
  VV_RUNTIME_INFO.set(facade as object, currentInfo);
  return facade as unknown as VvSchema<Output, Input>;
}

export function unwrapVvSchema(schema: VvSchema<unknown, any, any>): z.ZodType {
  const result: z.ZodType | undefined = VV_SCHEMA_ZOD.get(schema as object);
  // UNTRUST-ALLOW-UNLOGGED-THROW: This indicates a programming error from passing a schema not created by this facade; logging here would duplicate the caller's exception handling and expose no actionable recovery path.
  if (!result) throw new TypeError("Expected a schema created by vv");
  return result;
}
export const unwrap: typeof unwrapVvSchema = unwrapVvSchema;

export function isValidatedValueFactory<T>(value: unknown): value is ValidatedValueFactory<T> {
  if (!value) return false;
  if (typeof value !== "object" && typeof value !== "function") return false;
  return !("~standard" in value) && "tryParse" in value && typeof value.tryParse === "function";
}


export function runtimeInfoOf(value: VvEntryT): RuntimeSchemaInfo {
  if (typeof value === "string") return { node: { kind: "enum", values: [value] } };
  if (isValidatedValueFactory(value)) return { node: { kind: "factory", factory: value as object } };
  return VV_RUNTIME_INFO.get(value as object) ?? { node: { kind: "leaf" } };
}
