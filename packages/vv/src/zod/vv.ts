import { z } from "zod";
import { createAugmentSchema } from "./augmentation.js";
import type { Result } from "neverthrow";
import type { Exposable } from "./Exposable.js";
import { CandidateValue, type CandidateFactoryT, type CandidateFactoryOutputT } from "./CandidateValue.js";
import { JsonExposed } from "./JsonExposed.js";
import { JsonMap, type JsonMapKey } from "./JsonMap.js";
import { ZodAdapter, type RecordMapBounds } from "./ZodAdapter.js";
import { ALLOWDUPS, UNIQUE, vvArray, type ArrayBoundsT, type DuplicatePolicyT } from "./vvArray.js";
import { ValidatedValue, type ValidationError } from "./ValidatedValue.js";
import { wrap, unwrap, runtimeInfoOf, isValidatedValueFactory, recordOutputEvidence, outputEvidenceOf, type RuntimeSchemaInfo, type RuntimeSchemaNode, type ObjectSchemaApi } from "./vvRuntime.js";
import { isCompatibleAugmentedOutput, isCompatibleOutput } from "./vvRecognition.js";
import type { ValidatedValueFactory, ValidatedNumberFactory, ValidatedValueFactoryOutputT, VvSafeParseResultT, VvSchema, VvObjectSchema, VvAugmentedSchema, VVInfer, InputT, InvariantProof, InvariantDescriptor, InvariantKeyDescriptor, BuiltinConstraint, ExactInvariantToken, ConstrainedArrayT, ConstrainedMapT, StructureOf, MetadataOutput, MetadataInput, PathAugmentedOutputT, PathAugmentedInputT, PathAugmentationRuleT, ExactPathTargets, ExactPathRules, VvFactoryT, VvNumberFactoryT, VvEntryT, OutputOfT, InputOfT, FactoryKeyT } from "./vvTypes.js";
export type * from "./vvTypes.js";
export { BUILTIN_CONSTRAINT, INVARIANT_PROOF, VV_SCHEMA_BRAND } from "./vvTypes.js";
export { isVvZodSchema } from "./vvRuntime.js";
const invariantPredicates: Map<symbol, (value: unknown) => boolean> = new Map();
const invariantKeySelectors: Map<symbol, (value: unknown) => unknown> = new Map();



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
  const runtimeInfo: RuntimeSchemaInfo = { node: { kind: "factory", factory: factory as object } };
  return wrap(z.number().transform((value: number, ctx: z.RefinementCtx): ValidatedNumberFactoryOutputT<F> => numberFactoryOutput(factory, value, ctx)), undefined, runtimeInfo) as VvSchema<ValidatedNumberFactoryOutputT<F>, number>;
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
  return wrap(schema, undefined, { node: { kind: "factory", factory: factory as object } }) as VvSchema<Output, string>;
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

type ValidatedNumberFactoryOutputT<F> = F extends abstract new (raw: number) => infer T ? T : F extends ValidatedNumberFactory<infer T> ? T : never;
type SchemaOrFactoryT<T> = VvSchema<T, any, any> | VvFactoryT<T> | string;

function asSchema<T>(schemaOrFactory: SchemaOrFactoryT<T>): z.ZodType<T> {
  if (typeof schemaOrFactory === "string") return unwrap(literal(schemaOrFactory)) as z.ZodType<T>;
  return (isValidatedValueFactory<T>(schemaOrFactory) ? unwrap(val(schemaOrFactory)) : unwrap(schemaOrFactory as VvSchema<T, any>)) as z.ZodType<T>;
}

function entrySchema(value: VvEntryT): z.ZodType {
  if (typeof value === "string") return unwrap(literal(value));
  return isValidatedValueFactory(value) ? unwrap(val(value)) : unwrap(value as VvSchema<unknown, any>);
}


function recordMap<F extends VvFactoryT<JsonMapKey> | (string & JsonMapKey), V, VS extends SchemaOrFactoryT<V>, const Bounds extends RecordMapBounds>(
  keyFactory: F, valueSchemaOrFactory: VS, bounds: Bounds
// UNTRUST-ALLOW-RECORD: This object-shaped type is required by Zod and JSON input/output contracts; replacing it with Map would change the public representation and serialization behavior. Dynamic keys are validated before access.
): VvSchema<ConstrainedMapT<FactoryKeyT<F>, OutputOfT<VS>, Bounds>, Record<string, InputOfT<VS>>, readonly ["map", F, VS]> {
  const runtimeBounds: RecordMapBounds = Object.freeze({ min: bounds.min, max: bounds.max });
  const key: z.ZodType<FactoryKeyT<F>> = asSchema(keyFactory as SchemaOrFactoryT<FactoryKeyT<F>>) as z.ZodType<FactoryKeyT<F>>;
  const value: z.ZodType<V> = asSchema(valueSchemaOrFactory) as z.ZodType<V>;
  const schema = ZodAdapter.recordMap(
    key,
    value, runtimeBounds
// UNTRUST-ALLOW-RECORD: This object-shaped type is required by Zod and JSON input/output contracts; replacing it with Map would change the public representation and serialization behavior. Dynamic keys are validated before access.
  );
  const runtimeInfo: RuntimeSchemaInfo = {
    node: { kind: "map", key: keyFactory, value: valueSchemaOrFactory as VvEntryT, bounds: runtimeBounds },
  };
  const trackedSchema: z.ZodType<JsonMap<FactoryKeyT<F>, V>> = schema.transform((value: JsonMap<FactoryKeyT<F>, V>): JsonMap<FactoryKeyT<F>, V> => {
    recordOutputEvidence(value, runtimeInfo);
    return value;
  });
  return wrap(trackedSchema, undefined, runtimeInfo) as unknown as VvSchema<ConstrainedMapT<FactoryKeyT<F>, OutputOfT<VS>, Bounds>, Record<string, InputOfT<VS>>, readonly ["map", F, VS]>;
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
function object<const S extends Record<string, VvEntryT>>(shape: S): VvObjectSchema<MetadataOutput<S>, MetadataInput<S>, S> {
// UNTRUST-ALLOW-RECORD: This object-shaped type is required by Zod and JSON input/output contracts; replacing it with Map would change the public representation and serialization behavior. Dynamic keys are validated before access.
  const schemaShape: S = Object.freeze({ ...shape });
  const zodShape: Record<string, z.ZodType> = objectShape(schemaShape);
  const runtimeInfo: RuntimeSchemaInfo = { node: { kind: "object", shape: schemaShape } };
  const trackedSchema = z.object(zodShape).strict().transform((output) => {
    const protectedOutput = protectParsedOutput(output);
    recordOutputEvidence(protectedOutput, runtimeInfo);
    return protectedOutput;
  });
  const objectApi: ObjectSchemaApi = {
    is(value: unknown): boolean {
      return isCompatibleOutput(value, runtimeInfo);
    },
    extend(addedShape: Record<string, VvEntryT>): unknown {
      return object({ ...schemaShape, ...addedShape });
    },
  };
  return wrap(trackedSchema, objectApi, runtimeInfo) as unknown as VvObjectSchema<MetadataOutput<S>, MetadataInput<S>, S>;
}

function union<const S extends readonly VvEntryT[]>(schemas: S): VvSchema<OutputOfT<S[number]>, InputOfT<S[number]>, readonly ["union", S]> {
  const members: readonly VvEntryT[] = Object.freeze([...schemas]);
  const zodSchemas: z.ZodType[] = members.map(entrySchema);
  const schema = z.union(zodSchemas as [z.ZodType, z.ZodType, ...z.ZodType[]]);
  const runtimeInfo: RuntimeSchemaInfo = { node: { kind: "union", members } };
  return wrap(schema, undefined, runtimeInfo) as VvSchema<OutputOfT<S[number]>, InputOfT<S[number]>, readonly ["union", S]>;
}

function array<S extends VvSchema<unknown, any, any>, const Bounds extends ArrayBoundsT>(schema: S, bounds: Bounds, policy: typeof UNIQUE): VvSchema<ConstrainedArrayT<VVInfer<S>, Bounds, typeof UNIQUE>, InputT<S>[], readonly ["array", S]>;
function array<S extends VvSchema<unknown, any, any>, const Bounds extends ArrayBoundsT, const Id extends symbol, Key>(schema: S, bounds: Bounds, policy: typeof UNIQUE, selector: InvariantKeyDescriptor<Id, VVInfer<S>, Key>): VvSchema<ConstrainedArrayT<VVInfer<S>, Bounds, readonly [typeof UNIQUE, Id]>, InputT<S>[], readonly ["array", S]>;
function array<S extends VvSchema<unknown, any, any>, const Bounds extends ArrayBoundsT>(schema: S, bounds: Bounds, policy: typeof ALLOWDUPS): VvSchema<ConstrainedArrayT<VVInfer<S>, Bounds, typeof ALLOWDUPS>, InputT<S>[], readonly ["array", S]>;
function array<S extends VvSchema<unknown, any, any>, const Bounds extends ArrayBoundsT>(schema: S, bounds: Bounds, ...policy: DuplicatePolicyT<VVInfer<S>>): VvSchema<ConstrainedArrayT<VVInfer<S>, Bounds, DuplicatePolicyT<VVInfer<S>>[0]>, InputT<S>[], readonly ["array", S]>;
function array<F extends VvFactoryT, const Bounds extends ArrayBoundsT>(factory: F, bounds: Bounds, policy: typeof UNIQUE): VvSchema<ConstrainedArrayT<ValidatedValueFactoryOutputT<F>, Bounds, typeof UNIQUE>, unknown[], readonly ["array", F]>;
function array<F extends VvFactoryT, const Bounds extends ArrayBoundsT, const Id extends symbol, Key>(factory: F, bounds: Bounds, policy: typeof UNIQUE, selector: InvariantKeyDescriptor<Id, ValidatedValueFactoryOutputT<F>, Key>): VvSchema<ConstrainedArrayT<ValidatedValueFactoryOutputT<F>, Bounds, readonly [typeof UNIQUE, Id]>, unknown[], readonly ["array", F]>;
function array<F extends VvFactoryT, const Bounds extends ArrayBoundsT>(factory: F, bounds: Bounds, policy: typeof ALLOWDUPS): VvSchema<ConstrainedArrayT<ValidatedValueFactoryOutputT<F>, Bounds, typeof ALLOWDUPS>, unknown[], readonly ["array", F]>;
function array<F extends VvFactoryT, const Bounds extends ArrayBoundsT>(factory: F, bounds: Bounds, ...policy: DuplicatePolicyT<ValidatedValueFactoryOutputT<F>>): VvSchema<ConstrainedArrayT<ValidatedValueFactoryOutputT<F>, Bounds, DuplicatePolicyT<ValidatedValueFactoryOutputT<F>>[0]>, unknown[], readonly ["array", F]>;
function array<const S extends string, const Bounds extends ArrayBoundsT>(value: S, bounds: Bounds, ...policy: DuplicatePolicyT<S>): VvSchema<ConstrainedArrayT<S, Bounds, DuplicatePolicyT<S>[0]>, S[], readonly ["array", S]>;
function array<T>(schemaOrFactory: VvSchema<T, any, any> | VvFactoryT<T> | string, bounds: ArrayBoundsT, ...policy: DuplicatePolicyT<T> | [typeof UNIQUE, InvariantKeyDescriptor<symbol, T, unknown>]): VvSchema<ReadonlyArray<T> & BuiltinConstraint<readonly ["array", ArrayBoundsT, unknown]>, unknown[], unknown> {
  const schema: z.ZodType<T> = asSchema(schemaOrFactory as SchemaOrFactoryT<T>);
  const build: (item: z.ZodType<T>, limits: ArrayBoundsT, ...duplicatePolicy: DuplicatePolicyT<T>) => z.ZodType<T[]> = vvArray as (item: z.ZodType<T>, limits: ArrayBoundsT, ...duplicatePolicy: DuplicatePolicyT<T>) => z.ZodType<T[]>;
  const selector = policy[1];
  const runtimePolicy: DuplicatePolicyT<T> = policy[0] === UNIQUE && selector !== undefined
    ? [UNIQUE, typeof selector === "function" ? selector : (value: T): unknown => selector.selector(value)]
    : policy as DuplicatePolicyT<T>;
  const arraySchema: z.ZodType<T[]> = build(schema as z.ZodType<T>, bounds, ...runtimePolicy);
  const runtimeInfo: RuntimeSchemaInfo = {
    node: {
      kind: "array",
      item: schemaOrFactory as VvEntryT,
      bounds: Object.freeze({ min: bounds.min, max: bounds.max }),
      policy: policy as DuplicatePolicyT<unknown>,
      ...(policy[0] === UNIQUE && selector !== undefined
        ? { selectorIdentity: typeof selector === "function" ? selector as (value: unknown) => unknown : selector.id }
        : {}),
    },
  };
  return wrap(arraySchema.transform((value: T[]): T[] => {
    const protectedValue: T[] = protectParsedOutput(value);
    recordOutputEvidence(protectedValue, runtimeInfo);
    return protectedValue;
  }), undefined, runtimeInfo) as unknown as VvSchema<ReadonlyArray<T> & BuiltinConstraint<readonly ["array", ArrayBoundsT, unknown]>, unknown[], unknown>;
}

function lazy<S extends VvSchema<unknown, any, any>>(getter: () => S): VvSchema<VVInfer<S>, InputT<S>, StructureOf<S>> {
  const get = (): z.ZodType => unwrap(getter());
  const schema = z.lazy(get);
  const runtimeInfo: RuntimeSchemaInfo = { node: { kind: "lazy", get: getter as () => VvSchema<unknown, any, any> } };
  return wrap(schema, undefined, runtimeInfo) as VvSchema<VVInfer<S>, InputT<S>, StructureOf<S>>;
}

function enumSchema<const T extends readonly [string, ...string[]]>(values: T): VvSchema<T[number], T[number]> {
  return wrap(z.enum(values), undefined, { node: { kind: "enum", values } });
}

function literal<const S extends string>(value: S): VvSchema<S, S> {
  return enumSchema([value]);
}

function booleanSchema(): VvSchema<boolean, boolean> { return wrap(z.boolean(), undefined, { node: { kind: "enum", values: [true, false] } }); }

interface VvApi {
  val: typeof val;
  optional: typeof optional;
  candidate: typeof candidate;
  number: typeof number;
  refine<Output, Input, Structure>(schema: VvSchema<Output, Input, Structure>, predicate: (value: Output) => boolean, message?: string): VvSchema<Output, Input, Structure>;
  invariant<const Id extends symbol, Output>(
    id: Id & ExactInvariantToken<Id>, predicate: (value: Output) => boolean, message: string
  ): InvariantDescriptor<Id, Output>;
  invariantKey<const Id extends symbol, Value, Key>(
    id: Id & ExactInvariantToken<Id>, selector: (value: Value) => Key
  ): InvariantKeyDescriptor<Id, Value, Key>;
  refine<Output, Input, Structure, const Id extends symbol>(
    schema: VvSchema<Output, Input, Structure>, invariant: InvariantDescriptor<Id, Output>
  ): VvSchema<Output & InvariantProof<Id>, Input, Structure>;
  augment<Schema extends VvSchema<unknown, any, any>, const Targets extends readonly string[], const Fields extends Record<string, VvEntryT>>(
    schema: Schema & (unknown extends StructureOf<Schema> ? never : unknown), options: { readonly targets: Targets & ExactPathTargets<Targets>; readonly fields: Fields }
  ): VvAugmentedSchema<PathAugmentedOutputT<Schema, { readonly targets: Targets; readonly fields: Fields }>, PathAugmentedInputT<Schema, { readonly targets: Targets; readonly fields: Fields }>, VVInfer<Schema>>;
  augment<Schema extends VvSchema<unknown, any, any>, const Rules extends readonly PathAugmentationRuleT<readonly string[], Record<string, VvEntryT>>[]>(
    schema: Schema & (unknown extends StructureOf<Schema> ? never : unknown), options: Rules & ExactPathRules<Rules>
  ): VvAugmentedSchema<PathAugmentedOutputT<Schema, Rules>, PathAugmentedInputT<Schema, Rules>, VVInfer<Schema>>;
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

function refineSchema<Output, Input, Structure>(schema: VvSchema<Output, Input, Structure>, predicate: (value: Output) => boolean, message?: string): VvSchema<Output, Input, Structure>;
function refineSchema<Output, Input, Structure, const Id extends symbol>(schema: VvSchema<Output, Input, Structure>, invariant: InvariantDescriptor<Id, Output>): VvSchema<Output & InvariantProof<Id>, Input, Structure>;
function refineSchema<Output, Input, Structure>(
  schema: VvSchema<Output, Input, Structure>, predicateOrInvariant: ((value: Output) => boolean) | InvariantDescriptor<symbol, Output>, message?: string
): VvSchema<Output, Input, Structure> {
  const namedInvariant: boolean = typeof predicateOrInvariant !== "function";
  let predicate: (value: Output) => boolean;
  let issueMessage: string;
  if (typeof predicateOrInvariant === "function") {
    predicate = predicateOrInvariant;
    issueMessage = message ?? "Invalid value.";
  } else {
    predicate = predicateOrInvariant.predicate;
    issueMessage = predicateOrInvariant.message;
  }
  const proofIdentity: symbol | object = namedInvariant
    ? (predicateOrInvariant as InvariantDescriptor<symbol, Output>).id
    : {};
  const runtimeInfo: RuntimeSchemaInfo = {
    node: { kind: "refine", inner: schema as VvSchema<unknown, any, any>, predicate: predicate as (value: unknown) => boolean, message: issueMessage, proofIdentity },
  };
  const refined = (unwrap(schema) as z.ZodType<Output, Input>).superRefine((value, ctx): void => {
    if (namedInvariant && !isSupportedInvariantValue(value)) {
      ctx.addIssue({ code: "custom", message: "Invariant proofs do not support mutable class instances.", input: value });
      return;
    }
    if (!predicate(cloneForPredicate(value))) {
      ctx.addIssue({ code: "custom", message: issueMessage, input: value });
    }
  }).transform((value: Output): Output => {
    const protectedValue: Output = protectParsedOutput(value);
    recordOutputEvidence(protectedValue, runtimeInfo);
    return protectedValue;
  });
  return wrap(refined, undefined, runtimeInfo) as VvSchema<Output, Input, Structure>;
}

function protectParsedOutput<Value>(value: Value, seen: WeakSet<object> = new WeakSet<object>()): Value {
  if (typeof value !== "object" || value === null) return value;
  if (seen.has(value)) return value;
  seen.add(value);
  if (value instanceof JsonMap) {
    for (const [, entry] of value) protectParsedOutput(entry, seen);
    return (Object.isFrozen(value) ? value : Object.freeze(value)) as Value;
  }
  if (Array.isArray(value)) {
    for (const entry of value) protectParsedOutput(entry, seen);
    return (Object.isFrozen(value) ? value : Object.freeze(value)) as Value;
  }
  const prototype: object | null = Object.getPrototypeOf(value) as object | null;
  if (prototype !== Object.prototype && prototype !== null) return value;
  for (const key of Reflect.ownKeys(value)) {
    const descriptor: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor && "value" in descriptor) protectParsedOutput(descriptor.value, seen);
  }
  return (Object.isFrozen(value) ? value : Object.freeze(value)) as Value;
}

function isSupportedInvariantValue(value: unknown, seen: WeakSet<object> = new WeakSet<object>()): boolean {
  if (typeof value !== "object" || value === null) return true;
  if (ValidatedValue.isValidatedValue(value)) return true;
  if (value instanceof JsonMap) {
    if (!Object.isFrozen(value)) return false;
    for (const [, entry] of value) if (!isSupportedInvariantValue(entry, seen)) return false;
    return true;
  }
  if (seen.has(value)) return true;
  seen.add(value);
  if (Array.isArray(value)) return value.every((entry: unknown) => isSupportedInvariantValue(entry, seen));
  const prototype: object | null = Object.getPrototypeOf(value) as object | null;
  if (prototype !== Object.prototype && prototype !== null) return false;
  for (const key of Reflect.ownKeys(value)) {
    const descriptor: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !("value" in descriptor) || !isSupportedInvariantValue(descriptor.value, seen)) return false;
  }
  return true;
}

function cloneForPredicate<Value>(value: Value, copies: WeakMap<object, object> = new WeakMap<object, object>()): Value {
  if (typeof value !== "object" || value === null || ValidatedValue.isValidatedValue(value)) return value;
  const existing = copies.get(value);
  if (existing) return existing as Value;
  if (value instanceof JsonMap) {
    const clone = new JsonMap<JsonMapKey, unknown>();
    copies.set(value, clone);
    for (const [key, entry] of value) clone.set(key, cloneForPredicate(entry, copies));
    return clone as Value;
  }
  if (Array.isArray(value)) {
    const clone: unknown[] = [];
    copies.set(value, clone);
    for (const entry of value) clone.push(cloneForPredicate(entry, copies));
    return clone as Value;
  }
  const prototype: object | null = Object.getPrototypeOf(value) as object | null;
  if (prototype !== Object.prototype && prototype !== null) return value;
  const clone: Record<PropertyKey, unknown> = Object.create(prototype) as Record<PropertyKey, unknown>;
  copies.set(value, clone);
  for (const key of Reflect.ownKeys(value)) {
    const descriptor: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor && "value" in descriptor) {
      Object.defineProperty(clone, key, { ...descriptor, value: cloneForPredicate(descriptor.value, copies) });
    }
  }
  return clone as Value;
}

const augmentSchema = createAugmentSchema({ entrySchema, protectParsedOutput, isSupportedInvariantValue, cloneForPredicate });

export const vv: VvApi = {
  val,
  optional,
  candidate,
  number,
  refine: refineSchema,
  invariant<const Id extends symbol, Output>(
    id: Id & ExactInvariantToken<Id>, predicate: (value: Output) => boolean, message: string
  ): InvariantDescriptor<Id, Output> {
    const existing: ((value: unknown) => boolean) | undefined = invariantPredicates.get(id);
    if (existing && existing !== predicate) {
      throw new Error("An invariant token cannot be registered with a different predicate.");
    }
    invariantPredicates.set(id, predicate as (value: unknown) => boolean);
    return Object.freeze({ id, predicate, message });
  },
  invariantKey<const Id extends symbol, Value, Key>(
    id: Id & ExactInvariantToken<Id>, selector: (value: Value) => Key
  ): InvariantKeyDescriptor<Id, Value, Key> {
    const existing: ((value: unknown) => unknown) | undefined = invariantKeySelectors.get(id);
    if (existing && existing !== selector) {
      throw new Error("An invariant key token cannot be registered with a different selector.");
    }
    invariantKeySelectors.set(id, selector as (value: unknown) => unknown);
    return Object.freeze({ id, selector });
  },
  augment: augmentSchema,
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
