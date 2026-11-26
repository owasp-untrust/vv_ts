import { z } from "zod";
import type { Exposable } from "./Exposable.js";
import { JsonExposed } from "./JsonExposed.js";
import type { JsonMap, JsonMapKey } from "./JsonMap.js";
import { ZodAdapter, type RecordMapBounds } from "./ZodAdapter.js";
import { vvArray, type ArrayBounds, type ArraySchema, type DuplicatePolicy } from "./vvArray.js";
import type { ValidationResult } from "./ValidationResult.js";

export interface ValidatedValueFactory<T> { tryParse(input: string): ValidationResult<T, string>; }
export interface ValidatedNumberFactory<T> { tryParse(input: number): ValidationResult<T, number>; }
export type ValidatedValueFactoryOutput<F> = F extends abstract new (raw: string) => infer T
  ? T
  : F extends ValidatedValueFactory<infer T> ? T : never;

type SchemaOrFactory<T> = z.ZodType<T> | ValidatedValueFactory<T>;
type SchemaOutput<S> = S extends ValidatedValueFactory<unknown>
  ? ValidatedValueFactoryOutput<S>
  : S extends z.ZodType<infer T> ? T : never;
type SchemaInput<S> = S extends ValidatedValueFactory<unknown>
  ? string
  : S extends z.ZodType ? z.input<S> : never;
type FactoryKey<F extends ValidatedValueFactory<JsonMapKey>> = ValidatedValueFactoryOutput<F> & JsonMapKey;
type UnionEntry = z.ZodType | ValidatedValueFactory<unknown>;
type UnionSchema<S> = S extends ValidatedValueFactory<unknown>
  ? z.ZodType<ValidatedValueFactoryOutput<S>, string>
  : S extends z.ZodType ? S : never;
type UnionSchemas<S extends readonly UnionEntry[]> = { [K in keyof S]: UnionSchema<S[K]> };

type ObjectShapeEntry = z.ZodType | ValidatedValueFactory<unknown>;
type ObjectShape<S extends Record<string, ObjectShapeEntry>> = {
  [K in keyof S]: S[K] extends ValidatedValueFactory<unknown>
    ? z.ZodType<ValidatedValueFactoryOutput<S[K]>, string>
    : S[K] extends z.ZodType ? S[K] : never;
};

const VV_ZOD_SCHEMAS = new WeakSet<object>();
const VV_ZOD_SCHEMA_PROXIES = new WeakMap<object, z.ZodType>();

/** Returns true only for schemas created through the VV Zod facade. */
export function isVvZodSchema(schema: unknown): schema is z.ZodType {
  return ((typeof schema === "object" && schema !== null) || typeof schema === "function")
    && VV_ZOD_SCHEMAS.has(schema as object);
}

function vvZodSchema<S extends z.ZodType>(schema: S): S {
  if (isVvZodSchema(schema)) return schema;
  const existing = VV_ZOD_SCHEMA_PROXIES.get(schema);
  if (existing) return existing as S;

  const proxy = new Proxy(schema, {
    get(target, property) {
      const value: unknown = Reflect.get(target, property, target);
      if (typeof value !== "function" || property === "constructor") return value;
      return (...args: unknown[]) => {
        const result: unknown = Reflect.apply(value, target, args);
        return result instanceof z.ZodType ? vvZodSchema(result) : result;
      };
    },
  });
  VV_ZOD_SCHEMAS.add(proxy);
  VV_ZOD_SCHEMA_PROXIES.set(schema, proxy);
  return proxy as S;
}

function isValidatedValueFactory<T>(value: unknown): value is ValidatedValueFactory<T> {
  return ((typeof value === "object" && value !== null) || typeof value === "function")
    && "tryParse" in value
    && typeof value.tryParse === "function";
}

function val<F extends ValidatedValueFactory<unknown>>(
  factory: F
): z.ZodPipe<z.ZodString, z.ZodTransform<ValidatedValueFactoryOutput<F>, string>> {
  return vvZodSchema(z.string().transform((value, ctx) =>
    ZodAdapter.valueOrIssue(factory.tryParse(value), ctx)
  )) as z.ZodPipe<z.ZodString, z.ZodTransform<ValidatedValueFactoryOutput<F>, string>>;
}

function number<F extends ValidatedNumberFactory<unknown>>(
  factory: F
): z.ZodType<ValidatedNumberFactoryOutput<F>, number> {
  return vvZodSchema(z.number().transform((value, ctx) =>
    ZodAdapter.valueOrIssue(factory.tryParse(value), ctx)
  )) as z.ZodType<ValidatedNumberFactoryOutput<F>, number>;
}

type ValidatedNumberFactoryOutput<F> = F extends abstract new (raw: number) => infer T ? T : never;

function asSchema<T>(schemaOrFactory: SchemaOrFactory<T>): z.ZodType<T> {
  return isValidatedValueFactory<T>(schemaOrFactory)
    ? val(schemaOrFactory)
    : schemaOrFactory;
}

function recordMap<
  F extends ValidatedValueFactory<JsonMapKey>,
  V,
  VS extends SchemaOrFactory<V>
>(
  keyFactory: F,
  valueSchemaOrFactory: VS,
  bounds: RecordMapBounds
): z.ZodType<JsonMap<FactoryKey<F>, SchemaOutput<VS>>, Record<string, SchemaInput<VS>>> {
  return vvZodSchema(ZodAdapter.recordMap(
    val(keyFactory) as z.ZodType<FactoryKey<F>>,
    asSchema(valueSchemaOrFactory) as z.ZodType<V>,
    bounds
  )) as z.ZodType<JsonMap<FactoryKey<F>, SchemaOutput<VS>>, Record<string, SchemaInput<VS>>>;
}

function object<const S extends Record<string, ObjectShapeEntry>>(
  shape: S,
  params?: Parameters<typeof z.object>[1]
): z.ZodObject<ObjectShape<S>> {
  const zodShape: Record<string, z.ZodType> = {};
  for (const [key, value] of Object.entries(shape)) {
    zodShape[key] = isValidatedValueFactory(value) ? val(value) : value;
  }
  return vvZodSchema(z.object(zodShape, params).strict()) as z.ZodObject<ObjectShape<S>>;
}

function union<const S extends readonly UnionEntry[]>(
  schemas: S,
  params?: Parameters<typeof z.union>[1]
): z.ZodUnion<UnionSchemas<S>> {
  const zodSchemas = schemas.map(schema =>
    isValidatedValueFactory(schema) ? val(schema) : schema
  ) as unknown as UnionSchemas<S>;
  return vvZodSchema(z.union(zodSchemas, params)) as z.ZodUnion<UnionSchemas<S>>;
}

function array<S extends z.ZodType>(schema: S, bounds: ArrayBounds, ...policy: DuplicatePolicy<z.output<S>>): ArraySchema<S>;
function array<F extends ValidatedValueFactory<unknown>>(factory: F, bounds: ArrayBounds, ...policy: DuplicatePolicy<ValidatedValueFactoryOutput<F>>): z.ZodType<ValidatedValueFactoryOutput<F>[], unknown[]>;
function array<T>(schemaOrFactory: z.ZodType<T> | ValidatedValueFactory<T>, bounds: ArrayBounds, ...policy: DuplicatePolicy<T>): z.ZodType<T[], unknown[]> {
  const build = vvArray as (schemaOrFactory: z.ZodType<T> | ValidatedValueFactory<T>, bounds: ArrayBounds, ...policy: DuplicatePolicy<T>) => z.ZodType<T[], unknown[]>;
  return vvZodSchema(build(schemaOrFactory, bounds, ...policy));
}

function lazy<S extends z.ZodType>(getter: () => S): z.ZodLazy<S> {
  return vvZodSchema(z.lazy(getter));
}

function enumSchema<const T extends readonly [string, ...string[]]>(
  values: T,
  params?: Parameters<typeof z.enum>[1]
): z.ZodEnum<{ [K in T[number]]: K }> {
  return vvZodSchema(z.enum(values, params)) as z.ZodEnum<{ [K in T[number]]: K }>;
}

function booleanSchema(): z.ZodBoolean {
  return vvZodSchema(z.boolean());
}

export const vv = {
  val,
  number,
  JSONEXPOSED<V extends Exposable<unknown>>(schema: z.ZodType<V>) { return vvZodSchema(schema.transform(value => new JsonExposed(value))); },
  array,
  recordMap,
  object,
  union,
  lazy,
  enum: enumSchema,
  boolean: booleanSchema
};
