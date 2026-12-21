import { z } from "zod";
import type { Result } from "neverthrow";
import type { Exposable } from "./Exposable.js";
import { CandidateValue, type CandidateValidationResultT } from "./CandidateValue.js";
import { JsonExposed } from "./JsonExposed.js";
import type { JsonMap, JsonMapKey } from "./JsonMap.js";
import { ZodAdapter, type RecordMapBounds } from "./ZodAdapter.js";
import { vvArray, type ArrayBoundsT, type DuplicatePolicyT } from "./vvArray.js";
import type { ValidationError } from "./ValidatedValue.js";
import type { StandardSchemaV1 } from "@standard-schema/spec";

export interface ValidatedValueFactory<T> { tryParse(input: string): Result<T, ValidationError>; }
export interface ValidatedNumberFactory<T> { tryParse(input: number): Result<T, ValidationError>; }
export type ValidatedValueFactoryOutputT<F> = F extends abstract new (raw: string) => infer T
  ? T
  : F extends ValidatedValueFactory<infer T> ? T : never;

/** The deliberately small public surface of every VV schema. */
const VV_SCHEMA_BRAND: unique symbol = Symbol("@untrust/vv/zod-schema");
export type VvSafeParseResultT<Output> = CandidateValidationResultT<Output>;
export interface VvSchema<Output, Input = unknown> {
  readonly [VV_SCHEMA_BRAND]: true;
  parse(input: unknown): Output;
  safeParse(input: unknown): VvSafeParseResultT<Output>;
  optional(): VvSchema<Output | undefined, Input | undefined>;
  // UNTRUST-ALLOW-NULLISH: The nullable method must preserve null as a valid input and output because callers use this public schema API to model optional domain values that explicitly accept null.
  nullable(): VvSchema<Output | null, Input | null>;
  default(value: Exclude<Input, undefined>): VvSchema<Output, Input | undefined>;
  readonly "~standard": StandardSchemaV1<Input, Output>["~standard"];
}
export interface VvObjectSchema<Output, Input = unknown> extends VvSchema<Output, Input> {
  omit<const Keys extends keyof Output & string>(keys: Record<Keys, true>): VvObjectSchema<Omit<Output, Keys>, Omit<Input, Keys>>;
  extend<const Shape extends Record<string, VvEntryT>>(
    shape: Shape
  ): VvObjectSchema<
    Omit<Output, keyof Shape> & { readonly [Key in keyof Shape]: OutputOfT<Shape[Key]> },
    Omit<Input, keyof Shape> & { [Key in keyof Shape]: InputOfT<Shape[Key]> }
  >;
}

// ALLOW_EXACT_TYPE_NAME(VVInfer): VVInfer is not really a type - it's a type inference mechanism. Putting T at its end incorrectly makes it look like a type. "type" here is the mechanism - not the semantics.
export type VVInfer<S> = S extends VvSchema<infer O, unknown> ? O : S extends VvSchema<infer O, infer _I> ? O : never;
export type InputT<S> = S extends VvSchema<infer _O, infer I> ? I : never;
type VvFactoryT<T = unknown> = ValidatedValueFactory<T> & {
  readonly "~standard"?: never;
  readonly parse?: never;
  readonly safeParse?: never;
};
type VvNumberFactoryT<T = unknown> = ValidatedNumberFactory<T> & {
  readonly "~standard"?: never;
  readonly parse?: never;
  readonly safeParse?: never;
};
type CandidateFactoryT = {
  tryParse(input: string): Result<CandidateValue<any, any>, ValidationError>;
};
type CandidateFactoryOutputT<F extends CandidateFactoryT> = F extends {
  tryParse(input: string): Result<infer Candidate, ValidationError>;
} ? Candidate : never;
type VvEntryT = VvSchema<unknown, any> | VvFactoryT | string;
type OutputOfT<S> = S extends string ? S : S extends VvFactoryT ? ValidatedValueFactoryOutputT<S> : VVInfer<S>;
type InputOfT<S> = S extends string ? S : S extends VvFactoryT ? string : InputT<S>;
//type ObjectShapeT<S extends Record<string, VvEntryT>> = { [K in keyof S]: VvSchema<OutputOfT<S[K]>, InputOfT<S[K]>> };
type FactoryKeyT<F extends VvFactoryT<JsonMapKey> | string> = (F extends string ? F : ValidatedValueFactoryOutputT<F>) & JsonMapKey;

const VV_ZOD_SCHEMAS: WeakSet<object> = new WeakSet<object>();
const VV_ZOD_SCHEMA_PROXIES: WeakMap<object, VvSchema<unknown, unknown>> = new WeakMap<object, VvSchema<unknown, unknown>>();
const VV_SCHEMA_ZOD: WeakMap<object, z.ZodType> = new WeakMap<object, z.ZodType>();

/** Returns true only for schemas created through the VV Zod facade. */
export function isVvZodSchema(schema: unknown): schema is VvSchema<unknown, unknown> {
  return ((typeof schema === "object" && Boolean(schema)) || typeof schema === "function") && VV_ZOD_SCHEMAS.has(schema as object);
}

// TODO: replace VVSchema interface with a class.
function wrap<Output, Input = unknown>(schema: z.ZodObject<any>): VvObjectSchema<Output, Input>;
function wrap<Output, Input = unknown>(schema: z.ZodType<Output, Input>): VvSchema<Output, Input>;
function wrap<Output, Input = unknown>(schema: z.ZodType<Output, Input>): VvSchema<Output, Input> {
  const existing: VvSchema<unknown, unknown> | undefined = VV_ZOD_SCHEMA_PROXIES.get(schema);
  if (existing) return existing as VvSchema<Output, Input>;
  const facade: Record<string | symbol, unknown> = {
    [VV_SCHEMA_BRAND]: true as const,
    parse: (input: Input): Output => schema.parse(input),
    safeParse: (input: Input): VvSafeParseResultT<Output> => schema.safeParse(input) as VvSafeParseResultT<Output>,
    optional: (): VvSchema<Output | undefined, Input | undefined> => wrap(schema.optional()),
    // UNTRUST-ALLOW-NULLISH: The nullable method must preserve null as a valid input and output because callers use this public schema API to model optional domain values that explicitly accept null.
    nullable: (): VvSchema<Output | null, Input | null> => wrap(schema.nullable()),
    default: (value: Exclude<Input, undefined>): VvSchema<Output, Input | undefined> => wrap(schema.default(value as never)),
    "~standard": schema["~standard"],
  };
  if (schema instanceof z.ZodObject) {
    facade.omit = (keys: Record<string, true>): unknown => wrap((schema as z.ZodObject<any>).omit(keys as never));
    facade.extend = (shape: Record<string, VvEntryT>): unknown => wrap((schema as z.ZodObject<any>).extend(objectShape(shape)));
  }
  Object.freeze(facade);
  VV_ZOD_SCHEMAS.add(facade as object);
  VV_ZOD_SCHEMA_PROXIES.set(schema, facade as unknown as VvSchema<unknown, unknown>);
  VV_SCHEMA_ZOD.set(facade as object, schema as z.ZodType);
  return facade as unknown as VvSchema<Output, Input>;
}

function unwrapVvSchema(schema: VvSchema<unknown, any>): z.ZodType {
  const result: z.ZodType | undefined = VV_SCHEMA_ZOD.get(schema as object);
  // UNTRUST-ALLOW-UNLOGGED-THROW: This indicates a programming error from passing a schema not created by this facade; logging here would duplicate the caller's exception handling and expose no actionable recovery path.
  if (!result) throw new TypeError("Expected a schema created by vv");
  return result;
}
const unwrap: typeof unwrapVvSchema = unwrapVvSchema;

function isValidatedValueFactory<T>(value: unknown): value is ValidatedValueFactory<T> {
  if (!value) return false;
  if (typeof value !== "object" && typeof value !== "function") return false;
  return !("~standard" in value) && "tryParse" in value && typeof value.tryParse === "function";
}

function val<F extends VvFactoryT>(factory: F): VvSchema<ValidatedValueFactoryOutputT<F>, string>;
function val<const S extends string>(value: S): VvSchema<S, S>;
function val(value: VvFactoryT | string): VvSchema<any, any> {
  if (typeof value === "string") return literal(value);
  return stringFactorySchema(value);
}

function optional<F extends VvFactoryT>(factory: F): VvSchema<ValidatedValueFactoryOutputT<F> | undefined, string | undefined>;
function optional<const S extends string>(value: S): VvSchema<S | undefined, S | undefined>;
function optional(value: VvFactoryT | string): VvSchema<any, any> {
  return val(value as never).optional();
}

function number<F extends VvNumberFactoryT>(factory: F): VvSchema<ValidatedNumberFactoryOutputT<F>, number> {
  return wrap(z.number().transform((value: number, ctx: z.RefinementCtx): ValidatedNumberFactoryOutputT<F> => numberFactoryOutput(factory, value, ctx))) as VvSchema<ValidatedNumberFactoryOutputT<F>, number>;
}

function numberFactoryOutput<F extends VvNumberFactoryT>(
  factory: F,
  value: number,
  ctx: z.RefinementCtx
): ValidatedNumberFactoryOutputT<F> {
  const result: Result<ValidatedNumberFactoryOutputT<F>, ValidationError> = factory.tryParse(value) as Result<ValidatedNumberFactoryOutputT<F>, ValidationError>;
  return ZodAdapter.valueOrIssue(result, ctx);
}

function stringFactorySchema<Output>(
  factory: ValidatedValueFactory<Output>,
  outputIsValid: (output: Output) => boolean = (): boolean => true
): VvSchema<Output, string> {
  const schema: z.ZodType<Output, string> = z.string().transform((input: string, ctx: z.RefinementCtx): Output =>
    transformFactoryOutput(input, factory, outputIsValid, ctx)
  );
  return wrap(schema) as VvSchema<Output, string>;
}

function transformFactoryOutput<Output>(
  input: string,
  factory: ValidatedValueFactory<Output>,
  outputIsValid: (output: Output) => boolean,
  ctx: z.RefinementCtx
): Output {
  const result: Result<Output, ValidationError> = factory.tryParse(input);
  if (result.isErr()) return ZodAdapter.valueOrIssue(result, ctx);
  if (!outputIsValid(result.value)) {
    ctx.addIssue({
      code: "custom",
      message: "Candidate factory must return a CandidateValue.",
      input,
    });
    return z.NEVER;
  }
  return result.value;
}

function candidate<F extends CandidateFactoryT>(factory: F): VvSchema<CandidateFactoryOutputT<F>, string> {
  return stringFactorySchema(factory, CandidateValue.isCandidateValue) as VvSchema<CandidateFactoryOutputT<F>, string>;
}
type ValidatedNumberFactoryOutputT<F> = F extends abstract new (raw: number) => infer T
  ? T
  : F extends ValidatedNumberFactory<infer T> ? T : never;

type SchemaOrFactoryT<T> = VvSchema<T, any> | VvFactoryT<T> | string;
function asSchema<T>(schemaOrFactory: SchemaOrFactoryT<T>): z.ZodType<T> {
  if (typeof schemaOrFactory === "string") return unwrap(literal(schemaOrFactory)) as z.ZodType<T>;
  return (isValidatedValueFactory<T>(schemaOrFactory) ? unwrap(val(schemaOrFactory)) : unwrap(schemaOrFactory as VvSchema<T, any>)) as z.ZodType<T>;
}

function entrySchema(value: VvEntryT): z.ZodType {
  if (typeof value === "string") return unwrap(literal(value));
  return isValidatedValueFactory(value) ? unwrap(val(value)) : unwrap(value as VvSchema<unknown, any>);
}

function recordMap<F extends VvFactoryT<JsonMapKey> | (string & JsonMapKey), V, VS extends SchemaOrFactoryT<V>>(
  keyFactory: F, valueSchemaOrFactory: VS, bounds: RecordMapBounds
// UNTRUST-ALLOW-RECORD: This object-shaped type is required by Zod and JSON input/output contracts; replacing it with Map would change the public representation and serialization behavior. Dynamic keys are validated before access.
): VvSchema<JsonMap<FactoryKeyT<F>, OutputOfT<VS>>, Record<string, InputOfT<VS>>> {
  return wrap(ZodAdapter.recordMap(
    asSchema(keyFactory as SchemaOrFactoryT<FactoryKeyT<F>>) as z.ZodType<FactoryKeyT<F>>,
    asSchema(valueSchemaOrFactory) as z.ZodType<V>, bounds
// UNTRUST-ALLOW-RECORD: This object-shaped type is required by Zod and JSON input/output contracts; replacing it with Map would change the public representation and serialization behavior. Dynamic keys are validated before access.
  )) as VvSchema<JsonMap<FactoryKeyT<F>, OutputOfT<VS>>, Record<string, InputOfT<VS>>>;
}

function objectShape(shape: Record<string, VvEntryT>): Record<string, z.ZodType> {
  const zodShape: Record<string, z.ZodType> = {};
  for (const [key, value] of Object.entries(shape)) {
    Object.defineProperty(zodShape, key, {
      value: entrySchema(value),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return zodShape;
}

// UNTRUST-ALLOW-RECORD: This object-shaped type is required by Zod and JSON input/output contracts; replacing it with Map would change the public representation and serialization behavior. Dynamic keys are validated before access.
function object<const S extends Record<string, VvEntryT>>(shape: S): VvObjectSchema<{ readonly [K in keyof S]: OutputOfT<S[K]> }, { [K in keyof S]: InputOfT<S[K]> }> {
// UNTRUST-ALLOW-RECORD: This object-shaped type is required by Zod and JSON input/output contracts; replacing it with Map would change the public representation and serialization behavior. Dynamic keys are validated before access.
  const zodShape: Record<string, z.ZodType> = objectShape(shape);
  return wrap(z.object(zodShape).strict()) as VvObjectSchema<{ readonly [K in keyof S]: OutputOfT<S[K]> }, { [K in keyof S]: InputOfT<S[K]> }>;
}

function union<const S extends readonly VvEntryT[]>(schemas: S): VvSchema<OutputOfT<S[number]>, InputOfT<S[number]>> {
  const zodSchemas: z.ZodType[] = schemas.map(entrySchema);
  return wrap(z.union(zodSchemas as [z.ZodType, z.ZodType, ...z.ZodType[]])) as VvSchema<OutputOfT<S[number]>, InputOfT<S[number]>>;
}

function array<S extends VvSchema<unknown, any>>(schema: S, bounds: ArrayBoundsT, ...policy: DuplicatePolicyT<VVInfer<S>>): VvSchema<VVInfer<S>[], InputT<S>[]>;
function array<F extends VvFactoryT>(factory: F, bounds: ArrayBoundsT, ...policy: DuplicatePolicyT<ValidatedValueFactoryOutputT<F>>): VvSchema<ValidatedValueFactoryOutputT<F>[], unknown[]>;
function array<const S extends string>(value: S, bounds: ArrayBoundsT, ...policy: DuplicatePolicyT<S>): VvSchema<S[], S[]>;
function array<T>(schemaOrFactory: VvSchema<T, any> | VvFactoryT<T> | string, bounds: ArrayBoundsT, ...policy: DuplicatePolicyT<T>): VvSchema<T[], unknown[]> {
  const schema: z.ZodType<T> = asSchema(schemaOrFactory as SchemaOrFactoryT<T>);
  const build: (item: z.ZodType<T>, limits: ArrayBoundsT, ...duplicatePolicy: DuplicatePolicyT<T>) => z.ZodType<T[]> = vvArray as (item: z.ZodType<T>, limits: ArrayBoundsT, ...duplicatePolicy: DuplicatePolicyT<T>) => z.ZodType<T[]>;
  return wrap(build(schema as z.ZodType<T>, bounds, ...policy)) as VvSchema<T[], unknown[]>;
}

function lazy<S extends VvSchema<unknown, any>>(getter: () => S): VvSchema<VVInfer<S>, InputT<S>> {
  return wrap(z.lazy((): z.ZodType => unwrap(getter()))) as VvSchema<VVInfer<S>, InputT<S>>;
}

function enumSchema<const T extends readonly [string, ...string[]]>(values: T): VvSchema<T[number], T[number]> {
  return wrap(z.enum(values));
}

function literal<const S extends string>(value: S): VvSchema<S, S> {
  return enumSchema([value]);
}

function booleanSchema(): VvSchema<boolean, boolean> { return wrap(z.boolean()); }

interface VvApi {
  val: typeof val;
  optional: typeof optional;
  candidate: typeof candidate;
  number: typeof number;
  refine<Output, Input>(schema: VvSchema<Output, Input>, predicate: (value: Output) => boolean, message?: string): VvSchema<Output, Input>;
  guard<Output>(predicate: (value: unknown) => value is Output, message: string): VvSchema<Output>;
  expose<Output, Input>(schema: VvSchema<Exposable<Output>, Input>): VvSchema<Output, Input>;
  transform<Output, Input, Result>(schema: VvSchema<Output, Input>, convert: (value: Output) => Result): VvSchema<Result, Input>;
  JSONEXPOSED<V extends Exposable<unknown>, S extends VvSchema<V, any>>(schema: S): VvSchema<JsonExposed<V>, InputT<S>>;
  array: typeof array;
  recordMap: typeof recordMap;
  object: typeof object;
  union: typeof union;
  lazy: typeof lazy;
  enum: typeof enumSchema;
  literal: typeof literal;
  boolean: typeof booleanSchema;
}

export const vv: VvApi = {
  val,
  optional,
  candidate,
  number,
  refine<Output, Input>(schema: VvSchema<Output, Input>, predicate: (value: Output) => boolean, message?: string): VvSchema<Output, Input> {
    return wrap((unwrap(schema) as z.ZodType<Output, Input>).refine(predicate, message));
  },
  /** @deprecated A guard schema returns a plain value and discards VV disclosure behavior. Define a VV value class and compose it with vv.val instead. */
  guard<Output>(predicate: (value: unknown) => value is Output, message: string): VvSchema<Output> {
    return wrap(z.custom<Output>(predicate, message));
  },
  /** @deprecated Exposing a VV object as a primitive discards its disclosure behavior. Keep VV outputs wrapped; extract only at a deliberate compatibility boundary. */
  expose<Output, Input>(schema: VvSchema<Exposable<Output>, Input>): VvSchema<Output, Input> {
    return wrap((unwrap(schema) as z.ZodType<Exposable<Output>, Input>).transform((value: Exposable<Output>): Output => value.exposeUnchecked()));
  },
  /** @deprecated Prefer a VV value class or schema composition that preserves the validated VV value and its disclosure behavior. */
  transform<Output, Input, Result>(schema: VvSchema<Output, Input>, convert: (value: Output) => Result): VvSchema<Result, Input> {
    return wrap((unwrap(schema) as z.ZodType<Output, Input>).transform(convert));
  },
  JSONEXPOSED<V extends Exposable<unknown>, S extends VvSchema<V, any>>(schema: S): VvSchema<JsonExposed<V>, InputT<S>> {
    const zodSchema: z.ZodType<V, InputT<S>> = unwrap(schema) as z.ZodType<V, InputT<S>>;
    return wrap(zodSchema.transform((value: V): JsonExposed<V> => new JsonExposed(value))) as VvSchema<JsonExposed<V>, InputT<S>>;
  },
  array,
  recordMap,
  object,
  union,
  lazy,
  enum: enumSchema,
  literal,
  boolean: booleanSchema,
};
