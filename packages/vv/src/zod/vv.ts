import { z } from "zod";
import type { Exposable } from "./Exposable.js";
import { JsonExposed } from "./JsonExposed.js";
import type { JsonMap, JsonMapKey } from "./JsonMap.js";
import { ZodAdapter, type RecordMapBounds } from "./ZodAdapter.js";
import { vvArray, type ArrayBounds, type DuplicatePolicy } from "./vvArray.js";
import type { ValidationResult } from "./ValidationResult.js";
import type { StandardSchemaV1 } from "../index.js";

export interface ValidatedValueFactory<T> { tryParse(input: string): ValidationResult<T, string>; }
export interface ValidatedNumberFactory<T> { tryParse(input: number): ValidationResult<T, number>; }
export type ValidatedValueFactoryOutput<F> = F extends abstract new (raw: string) => infer T
  ? T
  : F extends ValidatedValueFactory<infer T> ? T : never;

/** The deliberately small public surface of every VV schema. */
declare const VV_SCHEMA_BRAND: unique symbol;
export type VvSafeParseResult<Output> =
  | { readonly success: true; readonly data: Output }
  | { readonly success: false; readonly error: { readonly issues: readonly StandardSchemaV1.Issue[] } };
export interface VvSchema<Output, Input = unknown> {
  readonly [VV_SCHEMA_BRAND]: true;
  parse(input: unknown): Output;
  safeParse(input: unknown): VvSafeParseResult<Output>;
  optional(): VvSchema<Output | undefined, Input | undefined>;
  nullable(): VvSchema<Output | null, Input | null>;
  default(value: Exclude<Input, undefined>): VvSchema<Output, Input | undefined>;
  readonly "~standard": StandardSchemaV1<Input, Output>["~standard"];
}

export type Infer<S> = S extends VvSchema<infer O, unknown> ? O : S extends VvSchema<infer O, infer _I> ? O : never;
export type Input<S> = S extends VvSchema<infer _O, infer I> ? I : never;
type VvFactory<T = unknown> = ValidatedValueFactory<T> & {
  readonly "~standard"?: never;
  readonly parse?: never;
  readonly safeParse?: never;
};
type VvNumberFactory<T = unknown> = ValidatedNumberFactory<T> & {
  readonly "~standard"?: never;
  readonly parse?: never;
  readonly safeParse?: never;
};
type VvEntry = VvSchema<unknown, any> | VvFactory;
type OutputOf<S> = S extends VvFactory ? ValidatedValueFactoryOutput<S> : Infer<S>;
type InputOf<S> = S extends VvFactory ? string : Input<S>;
type ObjectShape<S extends Record<string, VvEntry>> = { [K in keyof S]: VvSchema<OutputOf<S[K]>, InputOf<S[K]>> };
type FactoryKey<F extends VvFactory<JsonMapKey>> = ValidatedValueFactoryOutput<F> & JsonMapKey;

const VV_ZOD_SCHEMAS = new WeakSet<object>();
const VV_ZOD_SCHEMA_PROXIES = new WeakMap<object, VvSchema<unknown, unknown>>();
const VV_SCHEMA_ZOD = new WeakMap<object, z.ZodType>();

/** Returns true only for schemas created through the VV Zod facade. */
export function isVvZodSchema(schema: unknown): schema is VvSchema<unknown, unknown> {
  return ((typeof schema === "object" && schema !== null) || typeof schema === "function") && VV_ZOD_SCHEMAS.has(schema as object);
}

function wrap<Output, Input = unknown>(schema: z.ZodType<Output, Input>): VvSchema<Output, Input> {
  const existing = VV_ZOD_SCHEMA_PROXIES.get(schema);
  if (existing) return existing as VvSchema<Output, Input>;
  const facade: VvSchema<Output, Input> = Object.freeze({
    [VV_SCHEMA_BRAND]: true as const,
    parse: (input: Input) => schema.parse(input),
    safeParse: (input: Input) => schema.safeParse(input),
    optional: () => wrap(schema.optional()),
    nullable: () => wrap(schema.nullable()),
    default: (value: Exclude<Input, undefined>) => wrap(schema.default(value as never)),
    "~standard": schema["~standard"],
  });
  VV_ZOD_SCHEMAS.add(facade as object);
  VV_ZOD_SCHEMA_PROXIES.set(schema, facade as VvSchema<unknown, unknown>);
  VV_SCHEMA_ZOD.set(facade as object, schema as z.ZodType);
  return facade;
}

function unwrapVvSchema(schema: VvSchema<unknown, any>): z.ZodType {
  const result = VV_SCHEMA_ZOD.get(schema as object);
  if (!result) throw new TypeError("Expected a schema created by vv");
  return result;
}
const unwrap = unwrapVvSchema;

function isValidatedValueFactory<T>(value: unknown): value is ValidatedValueFactory<T> {
  return ((typeof value === "object" && value !== null) || typeof value === "function")
    && !("~standard" in value)
    && "tryParse" in value && typeof value.tryParse === "function";
}

function val<F extends VvFactory>(factory: F): VvSchema<ValidatedValueFactoryOutput<F>, string> {
  return wrap(z.string().transform((value, ctx) =>
    ZodAdapter.valueOrIssue(factory.tryParse(value), ctx)
  )) as VvSchema<ValidatedValueFactoryOutput<F>, string>;
}

function number<F extends VvNumberFactory>(factory: F): VvSchema<ValidatedNumberFactoryOutput<F>, number> {
  return wrap(z.number().transform((value, ctx) =>
    ZodAdapter.valueOrIssue(factory.tryParse(value), ctx)
  )) as VvSchema<ValidatedNumberFactoryOutput<F>, number>;
}
type ValidatedNumberFactoryOutput<F> = F extends abstract new (raw: number) => infer T ? T : never;

type SchemaOrFactory<T> = VvSchema<T, any> | VvFactory<T>;
function asSchema<T>(schemaOrFactory: SchemaOrFactory<T>): z.ZodType<T> {
  return (isValidatedValueFactory<T>(schemaOrFactory) ? unwrap(val(schemaOrFactory)) : unwrap(schemaOrFactory as VvSchema<T, any>)) as z.ZodType<T>;
}

function recordMap<F extends VvFactory<JsonMapKey>, V, VS extends SchemaOrFactory<V>>(
  keyFactory: F, valueSchemaOrFactory: VS, bounds: RecordMapBounds
): VvSchema<JsonMap<FactoryKey<F>, OutputOf<VS>>, Record<string, InputOf<VS>>> {
  return wrap(ZodAdapter.recordMap(
    unwrap(val(keyFactory)) as z.ZodType<FactoryKey<F>>,
    asSchema(valueSchemaOrFactory) as z.ZodType<V>, bounds
  )) as VvSchema<JsonMap<FactoryKey<F>, OutputOf<VS>>, Record<string, InputOf<VS>>>;
}

function object<const S extends Record<string, VvEntry>>(shape: S): VvSchema<{ readonly [K in keyof S]: OutputOf<S[K]> }, { [K in keyof S]: InputOf<S[K]> }> {
  const zodShape: Record<string, z.ZodType> = {};
  for (const [key, value] of Object.entries(shape)) {
    zodShape[key] = isValidatedValueFactory(value) ? unwrap(val(value)) : unwrap(value as VvSchema<unknown, any>);
  }
  return wrap(z.object(zodShape).strict()) as VvSchema<{ readonly [K in keyof S]: OutputOf<S[K]> }, { [K in keyof S]: InputOf<S[K]> }>;
}

function union<const S extends readonly VvEntry[]>(schemas: S): VvSchema<OutputOf<S[number]>, InputOf<S[number]>> {
  const zodSchemas = schemas.map(schema => isValidatedValueFactory(schema) ? unwrap(val(schema)) : unwrap(schema as VvSchema<unknown, any>));
  return wrap(z.union(zodSchemas as [z.ZodType, z.ZodType, ...z.ZodType[]])) as VvSchema<OutputOf<S[number]>, InputOf<S[number]>>;
}

function array<S extends VvSchema<unknown, any>>(schema: S, bounds: ArrayBounds, ...policy: DuplicatePolicy<Infer<S>>): VvSchema<Infer<S>[], Input<S>[]>;
function array<F extends VvFactory>(factory: F, bounds: ArrayBounds, ...policy: DuplicatePolicy<ValidatedValueFactoryOutput<F>>): VvSchema<ValidatedValueFactoryOutput<F>[], unknown[]>;
function array<T>(schemaOrFactory: VvSchema<T, any> | VvFactory<T>, bounds: ArrayBounds, ...policy: DuplicatePolicy<T>): VvSchema<T[], unknown[]> {
  const schema = isValidatedValueFactory<T>(schemaOrFactory) ? unwrap(val(schemaOrFactory)) : unwrap(schemaOrFactory);
  const build = vvArray as (item: z.ZodType<T>, limits: ArrayBounds, ...duplicatePolicy: DuplicatePolicy<T>) => z.ZodType<T[]>;
  return wrap(build(schema as z.ZodType<T>, bounds, ...policy)) as VvSchema<T[], unknown[]>;
}

function lazy<S extends VvSchema<unknown, any>>(getter: () => S): VvSchema<Infer<S>, Input<S>> {
  return wrap(z.lazy(() => unwrap(getter()))) as VvSchema<Infer<S>, Input<S>>;
}

function enumSchema<const T extends readonly [string, ...string[]]>(values: T): VvSchema<T[number], T[number]> {
  return wrap(z.enum(values));
}

function booleanSchema(): VvSchema<boolean, boolean> { return wrap(z.boolean()); }

export const vv = {
  val,
  number,
  JSONEXPOSED<V extends Exposable<unknown>, S extends VvSchema<V, any>>(schema: S): VvSchema<JsonExposed<V>, Input<S>> {
    return wrap(unwrap(schema).transform(value => new JsonExposed(value as V))) as VvSchema<JsonExposed<V>, Input<S>>;
  },
  array,
  recordMap,
  object,
  union,
  lazy,
  enum: enumSchema,
  boolean: booleanSchema,
};
