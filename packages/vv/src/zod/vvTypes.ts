import type { Result } from "neverthrow";
import type { JsonMap, JsonMapKey } from "./JsonMap.js";
import type { RecordMapBounds } from "./ZodAdapter.js";
import type { ArrayBoundsT, DuplicatePolicyT } from "./vvArray.js";
import type { ValidationError } from "./ValidatedValue.js";
import type { StandardSchemaV1 } from "@standard-schema/spec";

export interface ValidatedValueFactory<T> { tryParse(input: string): Result<T, ValidationError>; }
export interface ValidatedNumberFactory<T> { tryParse(input: number): Result<T, ValidationError>; }
export type ValidatedValueFactoryOutputT<F> = F extends abstract new (raw: string) => infer T
  ? T
  : F extends ValidatedValueFactory<infer T> ? T : never;

/** The deliberately small public surface of every VV schema. */
export const VV_SCHEMA_BRAND: unique symbol = Symbol("@untrust/vv/zod-schema");
export type VvSafeParseResultT<Output> =
  | { readonly success: true; readonly data: Output }
  | { readonly success: false; readonly error: { readonly issues: readonly StandardSchemaV1.Issue[] } };
export interface VvSchema<Output, Input = unknown, Structure = unknown> {
  readonly structureIdentity?: Structure;
  readonly [VV_SCHEMA_BRAND]: true;
  parse(input: unknown): Output;
  safeParse(input: unknown): VvSafeParseResultT<Output>;
  optional(): VvSchema<Output | undefined, Input | undefined, Structure>;
  // UNTRUST-ALLOW-NULLISH: The nullable method must preserve null as a valid input and output because callers use this public schema API to model optional domain values that explicitly accept null.
  nullable(): VvSchema<Output | null, Input | null, Structure>;
  default(value: Exclude<Input, undefined>): VvSchema<Output, Input | undefined, Structure>;
  readonly "~standard": StandardSchemaV1<Input, Output>["~standard"];
}
export interface VvObjectSchema<Output, Input = unknown, Shape extends Record<string, VvEntryT> = Record<string, VvEntryT>> extends VvSchema<Output, Input, { readonly objectShape: Shape }> {
  is(value: unknown): value is Output;
  extend<const AddedShape extends Record<string, VvEntryT>>(
    shape: AddedShape
  ): VvObjectSchema<
    Omit<Output, keyof AddedShape> & MetadataOutput<AddedShape>,
    Omit<Input, keyof AddedShape> & MetadataInput<AddedShape>,
    Omit<Shape, keyof AddedShape> & AddedShape
  >;
}
export interface VvAugmentedSchema<Output, Input, OriginalOutput> extends VvSchema<Output, Input> {
  is(value: unknown): value is Output;
  projectOriginal(snapshot: Output): OriginalOutput;
}

// ALLOW_EXACT_TYPE_NAME(VVInfer): VVInfer is not really a type - it's a type inference mechanism. Putting T at its end incorrectly makes it look like a type. "type" here is the mechanism - not the semantics.
export type VVInfer<S> = S extends VvSchema<infer O, infer _I, infer _Structure> ? O : never;
export type InputT<S> = S extends VvSchema<infer _O, infer I, infer _Structure> ? I : never;

export const INVARIANT_PROOF: unique symbol = Symbol("@untrust/vv/invariant-proof");
declare class InvariantProofBrand<Id extends symbol> {
  private readonly invariantProof: Id;
  readonly [INVARIANT_PROOF]: Id;
}
export type InvariantProof<Id extends symbol> = InvariantProofBrand<Id>;
export interface InvariantDescriptor<Id extends symbol, Output> {
  readonly id: Id;
  readonly predicate: (value: Output) => boolean;
  readonly message: string;
}
export interface InvariantKeyDescriptor<Id extends symbol, Value, Key> {
  readonly id: Id;
  readonly selector: (value: Value) => Key;
}

export const BUILTIN_CONSTRAINT: unique symbol = Symbol("@untrust/vv/builtin-constraint");
export type BuiltinConstraint<Constraint> = { readonly [BUILTIN_CONSTRAINT]: Constraint };
export type IsUnion<T, Whole = T> = T extends Whole ? ([Whole] extends [T] ? false : true) : never;
export type ExactInvariantToken<Id extends symbol> = symbol extends Id ? never : IsUnion<Id> extends true ? never : Id;
export type ConstrainedArrayT<Value, Bounds extends ArrayBoundsT, Policy> = ReadonlyArray<Value> & BuiltinConstraint<readonly ["array", Bounds, Policy]>;
export type ConstrainedMapT<Key extends JsonMapKey, Value, Bounds extends RecordMapBounds> = Omit<JsonMap<Key, Value>, "set" | "delete"> & BuiltinConstraint<readonly ["map", Bounds]>;
export type StructureOf<Schema> = Schema extends VvSchema<infer _Output, infer _Input, infer Structure> ? Structure : never;
type OptionalOutputMetadataKeys<Fields extends Record<string, VvEntryT>> = {
  [Key in keyof Fields]-?: undefined extends OutputOfT<Fields[Key]> ? Key : never
}[keyof Fields];
type RequiredOutputMetadataKeys<Fields extends Record<string, VvEntryT>> = Exclude<keyof Fields, OptionalOutputMetadataKeys<Fields>>;
type OptionalInputMetadataKeys<Fields extends Record<string, VvEntryT>> = {
  [Key in keyof Fields]-?: undefined extends InputOfT<Fields[Key]> ? Key : never
}[keyof Fields];
type RequiredInputMetadataKeys<Fields extends Record<string, VvEntryT>> = Exclude<keyof Fields, OptionalInputMetadataKeys<Fields>>;
export type MetadataOutput<Fields extends Record<string, VvEntryT>> =
  { readonly [Key in RequiredOutputMetadataKeys<Fields>]: OutputOfT<Fields[Key]> } &
  { readonly [Key in OptionalOutputMetadataKeys<Fields>]?: OutputOfT<Fields[Key]> };
export type MetadataInput<Fields extends Record<string, VvEntryT>> =
  { [Key in RequiredInputMetadataKeys<Fields>]: InputOfT<Fields[Key]> } &
  { [Key in OptionalInputMetadataKeys<Fields>]?: InputOfT<Fields[Key]> };

export type PathAugmentationRuleT<Targets extends readonly string[], Fields extends Record<string, VvEntryT>> = {
  readonly targets: Targets;
  readonly fields: Fields;
};
export type ExactPathTargets<Targets extends readonly string[]> = Targets extends readonly [string, ...string[]]
  ? string extends Targets[number] ? never : Targets
  : never;
export type ExactPathRules<Rules extends readonly PathAugmentationRuleT<readonly string[], Record<string, VvEntryT>>[]> = {
  readonly [Index in keyof Rules]: Rules[Index] extends PathAugmentationRuleT<infer Targets, infer Fields>
    ? PathAugmentationRuleT<ExactPathTargets<Targets>, Fields>
    : never
};
type SplitPath<Path extends string, Parts extends readonly string[] = []> = Path extends ""
  ? Parts
  : Path extends `${infer Head}.${infer Tail}`
    ? SplitPath<Tail, [...Parts, Head]>
    : [...Parts, Path];
type PathParts<Path extends string> = Path extends `.${infer Absolute}` ? SplitPath<Absolute> : SplitPath<Path>;
type SameParts<Left extends readonly string[], Right extends readonly string[]> = Left extends readonly [infer LH extends string, ...infer LT extends string[]]
  ? Right extends readonly [infer RH extends string, ...infer RT extends string[]]
    ? LH extends RH ? RH extends LH ? SameParts<LT, RT> : false : false
    : false
  : Right extends readonly [] ? true : false;
type TargetMatchesPath<Target extends string, Current extends readonly string[]> = Target extends `.${infer Absolute}`
  ? SameParts<Current, SplitPath<Absolute>>
  : Current extends readonly [...infer Prefix extends string[], ...PathParts<Target>]
    ? SameParts<PathParts<Target>, PathParts<Target>>
    : false;
type AnyTargetMatches<Targets extends readonly string[], Current extends readonly string[]> = true extends
  (Targets[number] extends infer Target extends string ? TargetMatchesPath<Target, Current> : never) ? true : false;
type RuleFieldsAtPath<Rule, Current extends readonly string[]> = Rule extends {
  readonly targets: infer Targets extends readonly string[];
  readonly fields: infer Fields extends Record<string, VvEntryT>;
} ? AnyTargetMatches<Targets, Current> extends true ? Fields : never : never;
type RuleUnion<Rules> = Rules extends readonly unknown[] ? Rules[number] : Rules;
type FieldsUnionAtPath<Rules, Current extends readonly string[]> = RuleFieldsAtPath<RuleUnion<Rules>, Current>;
type UnionToIntersection<Value> = (Value extends unknown ? (argument: Value) => void : never) extends (argument: infer Intersection) => void ? Intersection : never;
type FieldsAtPath<Rules, Current extends readonly string[]> = [FieldsUnionAtPath<Rules, Current>] extends [never]
  ? never
  : UnionToIntersection<FieldsUnionAtPath<Rules, Current>> extends infer Fields extends Record<string, VvEntryT> ? Fields : never;
type TypeEqual<Left, Right> = (<Value>() => Value extends Left ? 1 : 2) extends (<Value>() => Value extends Right ? 1 : 2) ? true : false;
type OutputWithoutInvariantProof<Output> = Omit<Output, keyof InvariantProof<symbol>>;
type PathObjectCore<Output, Shape extends Record<string, VvEntryT>, Rules, Current extends readonly string[]> = Output extends object
  ? Omit<Output, keyof Shape> & {
      [Key in keyof Output as Key extends keyof Shape ? Key : never]: Key extends keyof Shape
        ? PathSchemaOutput<Shape[Key], Rules, [...Current, Key & string]>
        : never
    }
  : Output;
type PathObjectHasChangedChild<Shape extends Record<string, VvEntryT>, Rules, Current extends readonly string[]> = true extends {
  [Key in keyof Shape]: HasTargetInSchema<Shape[Key], Rules, [...Current, Key & string]>
}[keyof Shape] ? true : false;
type RemoveChangedObjectProof<Value, Changed extends boolean> = Changed extends true ? OutputWithoutInvariantProof<Value> : Value;
type PathObjectOutput<Output, Shape extends Record<string, VvEntryT>, Rules, Current extends readonly string[]> =
  PathObjectCore<Output, Shape, Rules, Current> extends infer Core
    ? [FieldsAtPath<Rules, Current>] extends [never]
      ? RemoveChangedObjectProof<Core, PathObjectHasChangedChild<Shape, Rules, Current>>
      : Output extends object
        ? RemoveChangedObjectProof<Core, true> & MetadataOutput<Extract<FieldsAtPath<Rules, Current>, Record<string, VvEntryT>>>
        : Output
    : Output;
type PathObjectInput<Input, Shape extends Record<string, VvEntryT>, Rules, Current extends readonly string[]> = Input extends object
  ? Omit<Input, keyof Shape> & {
      [Key in keyof Input as Key extends keyof Shape ? Key : never]: Key extends keyof Shape
        ? PathSchemaInput<Shape[Key], Rules, [...Current, Key & string]>
        : never
    } & ([FieldsAtPath<Rules, Current>] extends [never] ? unknown : MetadataInput<Extract<FieldsAtPath<Rules, Current>, Record<string, VvEntryT>>>)
  : Input;
type PathArrayOutput<Output, Item, Rules, Current extends readonly string[]> = Output extends readonly unknown[]
  ? HasTargetInSchema<Item, Rules, Current> extends true
    ? PathSchemaOutput<Item, Rules, Current> extends infer ItemOutput
    ? TypeEqual<Output[number], ItemOutput> extends true
      ? Output
      : ReadonlyArray<ItemOutput> & Omit<Output, number | keyof BuiltinConstraint<unknown>> &
        (Output extends BuiltinConstraint<readonly ["array", infer Bounds, infer Policy]>
          ? BuiltinConstraint<readonly ["array", Bounds, readonly ["augmented", Policy]]>
          : unknown)
    : Output
    : Output
  : Output;
type PathMapOutput<Output, KeyFactory, ValueSchema, Rules, Current extends readonly string[]> =
  HasTargetInSchema<ValueSchema, Rules, Current> extends true
    ? Output extends BuiltinConstraint<readonly ["map", infer Bounds extends RecordMapBounds]>
      ? ConstrainedMapT<FactoryKeyT<Extract<KeyFactory, VvFactoryT<JsonMapKey> | (string & JsonMapKey)>>, PathSchemaOutput<ValueSchema, Rules, Current>, Bounds>
      : Output
    : Output;
type PathArrayInput<Input, Item, Rules, Current extends readonly string[]> = Input extends readonly unknown[]
  ? ReadonlyArray<PathSchemaInput<Item, Rules, Current>>
  : Input;
type PathMapInput<Input, ValueSchema, Rules, Current extends readonly string[]> =
  Input extends Record<string, unknown> ? { [Key in keyof Input]: PathSchemaInput<ValueSchema, Rules, Current> } : Input;
type PathSchemaOutput<Schema, Rules, Current extends readonly string[]> = Schema extends VvSchema<infer Output, infer _Input, infer Structure>
  ? Structure extends { readonly objectShape: infer Shape extends Record<string, VvEntryT> }
    ? PathObjectOutput<Output, Shape, Rules, Current>
    : Structure extends readonly ["array", infer Item]
      ? PathArrayOutput<Output, Item, Rules, Current>
      : Structure extends readonly ["map", infer KeyFactory, infer ValueSchema]
        ? PathMapOutput<Output, KeyFactory, ValueSchema, Rules, Current>
        : Structure extends readonly ["union", infer Members extends readonly VvEntryT[]]
          ? PathUnionOutput<Members, Rules, Current>
          : Output
  : OutputOfT<Schema>;
type PathSchemaInput<Schema, Rules, Current extends readonly string[]> = Schema extends VvSchema<infer _Output, infer Input, infer Structure>
  ? Structure extends { readonly objectShape: infer Shape extends Record<string, VvEntryT> }
    ? PathObjectInput<Input, Shape, Rules, Current>
    : Structure extends readonly ["array", infer Item]
      ? PathArrayInput<Input, Item, Rules, Current>
      : Structure extends readonly ["map", infer _KeyFactory, infer ValueSchema]
        ? PathMapInput<Input, ValueSchema, Rules, Current>
        : Structure extends readonly ["union", infer Members extends readonly VvEntryT[]]
          ? InputOfT<Members[number]> extends infer BranchInput ? BranchInput : Input
          : Input
  : InputOfT<Schema>;
type PathUnionOutput<Members extends readonly VvEntryT[], Rules, Current extends readonly string[]> =
  PathSchemaOutput<Members[number], Rules, Current>;
type HasTargetInSchema<Schema, Rules, Current extends readonly string[], Seen extends readonly unknown[] = []> =
  Schema extends Seen[number] ? false
    : Schema extends VvSchema<infer _Output, infer _Input, infer Structure>
      ? Structure extends { readonly objectShape: infer Shape extends Record<string, VvEntryT> }
        ? [FieldsAtPath<Rules, Current>] extends [never]
          ? true extends { [Key in keyof Shape]: HasTargetInSchema<Shape[Key], Rules, [...Current, Key & string], [...Seen, Schema]> }[keyof Shape]
            ? true : false
          : true
        : Structure extends readonly ["array", infer Item]
          ? HasTargetInSchema<Item, Rules, Current, [...Seen, Schema]>
          : Structure extends readonly ["map", infer _KeyFactory, infer ValueSchema]
            ? HasTargetInSchema<ValueSchema, Rules, Current, [...Seen, Schema]>
            : Structure extends readonly ["union", infer Members extends readonly VvEntryT[]]
              ? true extends HasTargetInSchema<Members[number], Rules, Current, [...Seen, Schema]> ? true : false
              : false
      : false;
export type PathAugmentedOutputT<Schema, Rules> = PathSchemaOutput<Schema, Rules, []>;
export type PathAugmentedInputT<Schema, Rules> = PathSchemaInput<Schema, Rules, []>;

export type VvFactoryT<T = unknown> = ValidatedValueFactory<T> & {
  readonly "~standard"?: never;
  readonly parse?: never;
  readonly safeParse?: never;
};
export type VvNumberFactoryT<T = unknown> = ValidatedNumberFactory<T> & {
  readonly "~standard"?: never;
  readonly parse?: never;
  readonly safeParse?: never;
};
export type VvEntryT = VvSchema<unknown, any, any> | VvFactoryT | string;
export type OutputOfT<S> = S extends string ? S : S extends VvFactoryT ? ValidatedValueFactoryOutputT<S> : VVInfer<S>;
export type InputOfT<S> = S extends string ? S : S extends VvFactoryT ? string : InputT<S>;
//type ObjectShapeT<S extends Record<string, VvEntryT>> = { [K in keyof S]: VvSchema<OutputOfT<S[K]>, InputOfT<S[K]>> };
export type FactoryKeyT<F extends VvFactoryT<JsonMapKey> | string> = (F extends string ? F : ValidatedValueFactoryOutputT<F>) & JsonMapKey;
