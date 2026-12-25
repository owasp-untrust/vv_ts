import { z } from "zod";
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


interface AugmentationRule {
  readonly targets: readonly string[];
  readonly fields: Readonly<Record<string, VvEntryT>>;
}

interface ActiveAugmentationRule {
  readonly requiredTargets: readonly AugmentationPath[];
  readonly optionalTargets: readonly AugmentationPath[];
  readonly fields: Readonly<Record<string, VvEntryT>>;
}

interface AugmentationContext {
  readonly rules: readonly AugmentationRule[];
  readonly metadataByInput: Map<object, Map<string, Record<string, unknown>>>;
}

function pathKey(path: readonly (string | number)[]): string {
  return path.map((part: string | number) => `${typeof part}:${String(part)}`).join("/");
}

interface AugmentationPath {
  readonly absolute: boolean;
  readonly segments: readonly string[];
}

function augmentationPathSegments(target: string): AugmentationPath {
  if (target === ".") return { absolute: true, segments: [] };
  const absolute: boolean = target.startsWith(".");
  return { absolute, segments: (absolute ? target.slice(1) : target).split(".") };
}

function pathMatches(fieldPath: readonly string[], target: AugmentationPath): boolean {
  if (fieldPath.length < target.segments.length) return false;
  if (target.absolute && fieldPath.length !== target.segments.length) return false;
  const offset: number = fieldPath.length - target.segments.length;
  return target.segments.every((segment: string, index: number) => fieldPath[offset + index] === segment);
}

function rootActiveRules(rules: readonly AugmentationRule[]): readonly ActiveAugmentationRule[] {
  return rules.map((rule) => ({
    requiredTargets: rule.targets.map(augmentationPathSegments),
    optionalTargets: [],
    fields: rule.fields,
  }));
}

function rulesForChild(rules: readonly ActiveAugmentationRule[], childKey: string): readonly ActiveAugmentationRule[] {
  const childRules: ActiveAugmentationRule[] = [];
  for (const rule of rules) {
    const requiredTargets: AugmentationPath[] = [];
    const optionalTargets: AugmentationPath[] = [];
    for (const path of rule.requiredTargets) {
      if (path.absolute) {
        if (path.segments[0] === childKey) {
          requiredTargets.push({ absolute: true, segments: path.segments.slice(1) });
        }
      } else {
        optionalTargets.push(path);
        if (path.segments[0] === childKey) {
          optionalTargets.push({ absolute: true, segments: path.segments.slice(1) });
        }
      }
    }
    for (const path of rule.optionalTargets) {
      if (path.absolute) {
        if (path.segments[0] === childKey) {
          optionalTargets.push({ absolute: true, segments: path.segments.slice(1) });
        }
      } else {
        optionalTargets.push(path);
        if (path.segments[0] === childKey) {
          optionalTargets.push({ absolute: true, segments: path.segments.slice(1) });
        }
      }
    }
    if (requiredTargets.length > 0 || optionalTargets.length > 0) childRules.push({ requiredTargets, optionalTargets, fields: rule.fields });
  }
  return childRules;
}

function matchingRules(fieldPath: readonly string[], rules: readonly ActiveAugmentationRule[]): readonly ActiveAugmentationRule[] {
  return rules.filter((rule: ActiveAugmentationRule) => [...rule.requiredTargets, ...rule.optionalTargets].some((path: AugmentationPath) => {
    return path.absolute ? path.segments.length === 0 : pathMatches(fieldPath, path);
  }));
}

function metadataFields(rules: readonly Pick<AugmentationRule, "fields">[]): Record<string, VvEntryT> {
  const fields: Record<string, VvEntryT> = {};
  for (const rule of rules) Object.assign(fields, rule.fields);
  return fields;
}

function schemaPathKey(fieldPath: readonly string[]): string {
  return fieldPath.map((segment) => `${segment.length}:${segment}`).join("|");
}

function saveMetadata(context: AugmentationContext, input: object, fieldPath: readonly string[], metadata: Record<string, unknown>): void {
  let byPath = context.metadataByInput.get(input);
  if (!byPath) { byPath = new Map<string, Record<string, unknown>>(); context.metadataByInput.set(input, byPath); }
  byPath.set(schemaPathKey(fieldPath), metadata);
}

function metadataFor(context: AugmentationContext, input: unknown, fieldPath: readonly string[]): Record<string, unknown> | undefined {
  if (typeof input !== "object" || input === null) return undefined;
  return context.metadataByInput.get(input)?.get(schemaPathKey(fieldPath));
}

function commitMetadata(source: AugmentationContext, destination: AugmentationContext): void {
  for (const [input, byPath] of source.metadataByInput) {
    let destinationByPath = destination.metadataByInput.get(input);
    if (!destinationByPath) { destinationByPath = new Map<string, Record<string, unknown>>(); destination.metadataByInput.set(input, destinationByPath); }
    for (const [path, metadata] of byPath) destinationByPath.set(path, metadata);
  }
}

function parserPolicy(policy: DuplicatePolicyT<unknown>): DuplicatePolicyT<unknown> {
  const selector: unknown = policy[1];
  if (policy[0] === UNIQUE && typeof selector === "object" && selector !== null && "selector" in selector) {
    return [UNIQUE, (selector as { readonly selector: (value: unknown) => unknown }).selector];
  }
  return policy;
}

function buildOriginalView(
  schema: VvEntryT,
  context: AugmentationContext,
  parsePath: readonly (string | number)[],
  fieldPath: readonly string[],
  activeRules: readonly ActiveAugmentationRule[] = rootActiveRules(context.rules)
): z.ZodType {
  const info: RuntimeSchemaInfo = runtimeInfoOf(schema);
  const node: RuntimeSchemaNode = info.node;
  if (node.kind === "object") {
    const shape: Record<string, z.ZodType> = {};
    for (const [key, child] of Object.entries(node.shape)) {
      shape[key] = buildOriginalView(child, context, [...parsePath, key], [...fieldPath, key], rulesForChild(activeRules, key));
    }
    const objectParser: z.ZodType = z.object(shape).strict().transform((value: unknown): unknown => {
      const protectedValue: unknown = protectParsedOutput(value);
      recordOutputEvidence(protectedValue, info);
      return protectedValue;
    });
    return z.preprocess((input: unknown): unknown => {
      if (typeof input !== "object" || input === null || Array.isArray(input)) return input;
      const targets: readonly ActiveAugmentationRule[] = matchingRules(fieldPath, activeRules);
      if (targets.length === 0) return input;
      const fields: Record<string, VvEntryT> = metadataFields(targets);
      const metadata: Record<string, unknown> = {};
      for (const key of Object.keys(fields)) {
        const descriptor: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(input, key);
        if (descriptor && "value" in descriptor) metadata[key] = descriptor.value;
      }
      saveMetadata(context, input, fieldPath, metadata);
      return copyRecord(input, new Set(Object.keys(fields)));
    }, objectParser);
  }
  if (node.kind === "array") {
    const item: z.ZodType = buildOriginalView(node.item, context, [...parsePath, 0], fieldPath, activeRules);
    const build: (element: z.ZodType, bounds: ArrayBoundsT, ...policy: DuplicatePolicyT<unknown>) => z.ZodType = vvArray as (element: z.ZodType, bounds: ArrayBoundsT, ...policy: DuplicatePolicyT<unknown>) => z.ZodType;
    return build(item, node.bounds, ...parserPolicy(node.policy)).transform((value: unknown): unknown => {
      const protectedValue: unknown = protectParsedOutput(value);
      recordOutputEvidence(protectedValue, info);
      return protectedValue;
    });
  }
  if (node.kind === "map") {
    const value: z.ZodType = buildOriginalView(node.value, context, [...parsePath, "*"], fieldPath, activeRules);
    const key: z.ZodType = entrySchema(node.key);
    const parser: z.ZodType = ZodAdapter.recordMap(key as z.ZodType<JsonMapKey>, value, node.bounds);
    return parser.transform((result: unknown): unknown => {
      recordOutputEvidence(result, info);
      return result;
    });
  }
  if (node.kind === "union") {
    const branches: z.ZodType[] = node.members.map((member: VvEntryT) => {
      const local: AugmentationContext = { rules: context.rules, metadataByInput: new Map() };
      return buildOriginalView(member, local, parsePath, fieldPath, activeRules).transform((value: unknown): unknown => {
        commitMetadata(local, context);
        return value;
      });
    });
    return z.union(branches as [z.ZodType, z.ZodType, ...z.ZodType[]]);
  }
  if (node.kind === "optional") return buildOriginalView(node.inner as VvEntryT, context, parsePath, fieldPath, activeRules).optional();
  if (node.kind === "nullable") return buildOriginalView(node.inner as VvEntryT, context, parsePath, fieldPath, activeRules).nullable();
  if (node.kind === "default") return buildOriginalView(node.inner as VvEntryT, context, parsePath, fieldPath, activeRules).prefault(node.defaultValue as never);
  if (node.kind === "refine") {
    const refinedInfo: RuntimeSchemaInfo = info;
    const inner: z.ZodType = buildOriginalView(node.inner as VvEntryT, context, parsePath, fieldPath, activeRules);
    return inner.superRefine((value: unknown, ctx: z.RefinementCtx): void => {
      if (typeof node.proofIdentity === "symbol" && !isSupportedInvariantValue(value)) {
        ctx.addIssue({ code: "custom", message: "Invariant proofs do not support mutable class instances.", input: value });
        return;
      }
      if (!node.predicate(cloneForPredicate(value))) ctx.addIssue({ code: "custom", message: node.message, input: value });
    }).transform((value: unknown): unknown => {
      const protectedValue: unknown = protectParsedOutput(value);
      recordOutputEvidence(protectedValue, refinedInfo);
      return protectedValue;
    });
  }
  if (node.kind === "lazy") return z.lazy(() => buildOriginalView(node.get(), context, parsePath, fieldPath, activeRules));
  return entrySchema(schema);
}

function copyRecord(value: object, omit: ReadonlySet<string> = new Set<string>()): Record<PropertyKey, unknown> {
  const prototype: object | null = Object.getPrototypeOf(value) as object | null;
  const copy: Record<PropertyKey, unknown> = Object.create(prototype) as Record<PropertyKey, unknown>;
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key === "string" && omit.has(key)) continue;
    const descriptor: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor && "value" in descriptor) Object.defineProperty(copy, key, { value: descriptor.value, enumerable: descriptor.enumerable ?? false, writable: true, configurable: true });
    else if (descriptor) Object.defineProperty(copy, key, { ...descriptor, configurable: true });
  }
  return copy;
}

function mergeIssues(ctx: z.RefinementCtx, issues: readonly z.core.$ZodIssue[], prefix: readonly (string | number)[] = []): void {
  for (const issue of issues) {
    ctx.addIssue({ code: "custom", message: issue.message, path: [...prefix, ...issue.path] });
  }
}

interface AugmentedValueResult { readonly success: boolean; readonly value?: unknown; }

function schemaProducedEvidence(schema: VvEntryT, evidence: RuntimeSchemaInfo, seen: Set<RuntimeSchemaInfo> = new Set()): boolean {
  if (typeof schema === "string" || isValidatedValueFactory(schema)) return false;
  const info: RuntimeSchemaInfo = runtimeInfoOf(schema);
  if (info === evidence) return true;
  if (seen.has(info)) return false;
  seen.add(info);
  const node: RuntimeSchemaNode = info.node;
  if (node.kind === "refine" || node.kind === "optional" || node.kind === "nullable" || node.kind === "default") return schemaProducedEvidence(node.inner as VvEntryT, evidence, seen);
  if (node.kind === "lazy") return schemaProducedEvidence(node.get(), evidence, seen);
  if (node.kind === "union") return node.members.some((member: VvEntryT) => schemaProducedEvidence(member, evidence, seen));
  return false;
}

function attachAugmentedOutput(
  schema: VvEntryT,
  value: unknown,
  rawInput: unknown,
  context: AugmentationContext,
  ctx: z.RefinementCtx,
  path: readonly (string | number)[],
  fieldPath: readonly string[] = [],
  activeRules: readonly ActiveAugmentationRule[] = rootActiveRules(context.rules)
): AugmentedValueResult {
  const info: RuntimeSchemaInfo = runtimeInfoOf(schema);
  const node: RuntimeSchemaNode = info.node;
  let output: unknown = value;
  if (node.kind === "object" && typeof value === "object" && value !== null && !Array.isArray(value)) {
    const result: Record<PropertyKey, unknown> = copyRecord(value);
    for (const key of Object.keys(node.shape)) {
      const outputDescriptor: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(value, key);
      if (!outputDescriptor || !("value" in outputDescriptor)) continue;
      const rawDescriptor: PropertyDescriptor | undefined = typeof rawInput === "object" && rawInput !== null
        ? Object.getOwnPropertyDescriptor(rawInput, key)
        : undefined;
      const child: AugmentedValueResult = attachAugmentedOutput(node.shape[key]!, outputDescriptor.value, rawDescriptor && "value" in rawDescriptor ? rawDescriptor.value : undefined, context, ctx, [...path, key], [...fieldPath, key], rulesForChild(activeRules, key));
      if (!child.success) return child;
      if (child.value !== outputDescriptor.value) Object.defineProperty(result, key, { value: child.value, enumerable: true, writable: true, configurable: true });
    }
    output = result;
  } else if (node.kind === "array" && Array.isArray(value)) {
    const rawArray: unknown[] = Array.isArray(rawInput) ? rawInput : [];
    const result: unknown[] = [];
    for (let index = 0; index < value.length; index += 1) {
      const child: AugmentedValueResult = attachAugmentedOutput(node.item, value[index], rawArray[index], context, ctx, [...path, index], fieldPath, activeRules);
      if (!child.success) return child;
      result.push(child.value);
    }
    output = result;
  } else if (node.kind === "map" && value instanceof JsonMap) {
    const result = new JsonMap<JsonMapKey, unknown>();
    for (const [key, entry] of value) {
      const rawKey = findRawMapKey(node.key, rawInput, key);
      const rawEntry = typeof rawInput === "object" && rawInput !== null && rawKey !== undefined
        ? Object.getOwnPropertyDescriptor(rawInput, rawKey)?.value
        : undefined;
      const child: AugmentedValueResult = attachAugmentedOutput(node.value, entry, rawEntry, context, ctx, [...path, rawKey ?? key.exposeUnchecked()], fieldPath, activeRules);
      if (!child.success) return child;
      result.set(key, child.value);
    }
    output = protectParsedOutput(result);
  } else if (node.kind === "union") {
    const evidence: RuntimeSchemaInfo | undefined = typeof value === "object" && value !== null ? outputEvidenceOf(value) : undefined;
    const selected: VvEntryT | undefined = evidence ? node.members.find((member: VvEntryT) => schemaProducedEvidence(member, evidence)) : undefined;
    if (selected) {
      const child: AugmentedValueResult = attachAugmentedOutput(selected, value, rawInput, context, ctx, path, fieldPath, activeRules);
      if (!child.success) return child;
      output = child.value;
    }
  } else if (node.kind === "refine" || node.kind === "optional" || node.kind === "nullable" || node.kind === "default") {
    if (value !== undefined && !(node.kind === "nullable" && value === null)) {
      const child: AugmentedValueResult = attachAugmentedOutput(node.inner, value, rawInput, context, ctx, path, fieldPath, activeRules);
      if (!child.success) return child;
      output = child.value;
    }
  } else if (node.kind === "lazy") {
    const child: AugmentedValueResult = attachAugmentedOutput(node.get(), value, rawInput, context, ctx, path, fieldPath, activeRules);
    if (!child.success) return child;
    output = child.value;
  }

  const targets: readonly ActiveAugmentationRule[] = node.kind === "object" ? matchingRules(fieldPath, activeRules) : [];
  if (targets.length > 0 && typeof output === "object" && output !== null && !Array.isArray(output) && !(output instanceof JsonMap)) {
    const metadata: Record<string, unknown> | undefined = metadataFor(context, rawInput, fieldPath);
    if (!metadata) {
      ctx.addIssue({ code: "custom", message: "Required augmentation metadata is missing.", path: [...path] });
      return { success: false };
    }
    const merged: Record<PropertyKey, unknown> = copyRecord(output);
    for (const [key, entrySchemaValue] of Object.entries(metadataFields(targets))) {
      const parsed: z.ZodSafeParseResult<unknown> = entrySchema(entrySchemaValue).safeParse(metadata[key]);
      if (!parsed.success) {
        mergeIssues(ctx, parsed.error.issues, [...path, key]);
        return { success: false };
      }
      if (parsed.data === undefined && !Object.hasOwn(metadata, key)) continue;
      Object.defineProperty(merged, key, { value: parsed.data, enumerable: true, writable: true, configurable: true });
    }
    output = protectParsedOutput(merged);
  }
  if (node.kind === "object" && typeof output === "object" && output !== null && !Array.isArray(output)) {
    const protectedOutput: unknown = protectParsedOutput(output);
    const evidenceInfo: RuntimeSchemaInfo = targets.length > 0
      ? { node: { kind: "augmented", inner: info, fields: metadataFields(targets) } }
      : info;
    recordOutputEvidence(protectedOutput, evidenceInfo);
    output = protectedOutput;
  }
  return { success: true, value: output };
}

function findRawMapKey(keyFactory: VvFactoryT | string, rawInput: unknown, parsedKey: JsonMapKey): string | undefined {
  if (typeof rawInput !== "object" || rawInput === null || Array.isArray(rawInput)) return undefined;
  const parser: z.ZodType = typeof keyFactory === "string" ? entrySchema(keyFactory) : entrySchema(keyFactory);
  for (const rawKey of Object.keys(rawInput)) {
    const result: z.ZodSafeParseResult<unknown> = parser.safeParse(rawKey);
    if (result.success && typeof result.data === "object" && result.data !== null && "exposeUnchecked" in result.data) {
      if ((result.data as JsonMapKey).exposeUnchecked() === parsedKey.exposeUnchecked()) return rawKey;
    }
  }
  return undefined;
}

type AugmentationConfiguration =
  | { readonly targets: readonly string[]; readonly fields: Readonly<Record<string, VvEntryT>> }
  | readonly { readonly targets: readonly string[]; readonly fields: Readonly<Record<string, VvEntryT>> }[];

function normalizeAugmentationRules(configuration: AugmentationConfiguration): readonly AugmentationRule[] {
  const source: readonly { readonly targets: readonly string[]; readonly fields: Readonly<Record<string, VvEntryT>> }[] = Array.isArray(configuration)
    ? configuration
    : [configuration as { readonly targets: readonly string[]; readonly fields: Readonly<Record<string, VvEntryT>> }];
  if (source.length === 0) throw new TypeError("An augmentation needs at least one rule.");
  const rules = source.map((rule): AugmentationRule => {
    if (!Array.isArray(rule.targets) || rule.targets.length === 0) throw new TypeError("An augmentation rule needs at least one target.");
    const targets = [...rule.targets];
    const targetSet = new Set<string>();
    for (const target of targets) {
      if (typeof target !== "string" || target.length === 0 || target.trim() !== target) throw new TypeError("An augmentation target must be a nonempty path without surrounding whitespace.");
      const path = augmentationPathSegments(target);
      if ((target !== "." && path.segments.length === 0) || path.segments.some((segment) => segment.length === 0 || segment.trim().length === 0)) throw new TypeError("An augmentation target contains an empty path segment.");
      if (targetSet.has(target)) throw new TypeError("An augmentation target cannot be repeated within one rule.");
      targetSet.add(target);
    }
    const ownFields: Record<string, VvEntryT> = {};
    for (const key of Object.keys(rule.fields)) {
      if (key === "__proto__" || key === "prototype" || key === "constructor") throw new TypeError("Prototype-sensitive metadata keys are not supported.");
      Object.defineProperty(ownFields, key, { value: rule.fields[key]!, enumerable: true, writable: false, configurable: false });
    }
    if (Object.keys(ownFields).length === 0) throw new TypeError("An augmentation rule needs at least one metadata field.");
    return Object.freeze({ targets: Object.freeze(targets), fields: Object.freeze(ownFields) });
  });
  return Object.freeze(rules);
}

function targetMatches(fieldPath: readonly string[], target: string): boolean {
  return pathMatches(fieldPath, augmentationPathSegments(target));
}

function terminalHasOnlyObjects(schema: VvEntryT, seen: Set<object> = new Set<object>()): boolean {
  if (typeof schema === "string" || isValidatedValueFactory(schema)) return false;
  if (seen.has(schema as object)) return true;
  seen.add(schema as object);
  const node: RuntimeSchemaNode = runtimeInfoOf(schema).node;
  if (node.kind === "object") return true;
  if (node.kind === "array") return terminalHasOnlyObjects(node.item, seen);
  if (node.kind === "map") return terminalHasOnlyObjects(node.value, seen);
  if (node.kind === "union") return node.members.length > 0 && node.members.every((member: VvEntryT) => terminalHasOnlyObjects(member, new Set(seen)));
  if (node.kind === "optional" || node.kind === "nullable" || node.kind === "default" || node.kind === "refine") return terminalHasOnlyObjects(node.inner, seen);
  if (node.kind === "lazy") return terminalHasOnlyObjects(node.get(), seen);
  return false;
}

function augmentationState(fieldPath: readonly string[], rules: readonly AugmentationRule[]): string {
  const targets: readonly AugmentationPath[] = rules.flatMap((rule) => rule.targets.map(augmentationPathSegments));
  const maxRelative: number = Math.max(0, ...targets.filter((target) => !target.absolute).map((target) => target.segments.length));
  const relativeTail: string = (maxRelative === 0 ? [] : fieldPath.slice(-maxRelative)).join("\u0000");
  const absoluteState: string = targets.filter((target) => target.absolute).map((target) => {
    return fieldPath.length <= target.segments.length && fieldPath.every((segment, index) => segment === target.segments[index]) ? fieldPath.join("\u0000") : "!";
  }).join("\u0001");
  return `${relativeTail}\u0002${absoluteState}`;
}

function ensureAugmentationSupported(schema: VvSchema<unknown, any, any>, rules: readonly AugmentationRule[]): void {
  const hits: Set<string> = new Set<string>();
  const seen: WeakMap<object, Set<string>> = new WeakMap<object, Set<string>>();
  const check = (current: VvEntryT, fieldPath: readonly string[], insideDefault: boolean): void => {
    if (typeof current === "string" || isValidatedValueFactory(current)) return;
    const state: string = `${augmentationState(fieldPath, rules)}\u0003${insideDefault ? "d" : "n"}`;
    let states = seen.get(current as object);
    if (!states) { states = new Set<string>(); seen.set(current as object, states); }
    if (states.has(state)) return;
    states.add(state);
    const node: RuntimeSchemaNode = runtimeInfoOf(current).node;
    if (node.kind === "object") {
      const matching: { rule: AugmentationRule; target: string; ruleIndex: number; targetIndex: number }[] = [];
      rules.forEach((rule, ruleIndex) => rule.targets.forEach((target, targetIndex) => {
        if (targetMatches(fieldPath, target)) matching.push({ rule, target, ruleIndex, targetIndex });
      }));
      if (matching.length > 0) {
        if (insideDefault) throw new TypeError("A default cannot enclose an augmentation target.");
        const countByRule: Map<number, number> = new Map<number, number>();
        for (const match of matching) {
          countByRule.set(match.ruleIndex, (countByRule.get(match.ruleIndex) ?? 0) + 1);
          hits.add(`${match.ruleIndex}:${match.targetIndex}`);
        }
        if ([...countByRule.values()].some((count) => count > 1)) throw new TypeError("Distinct targets in one rule overlap at an object occurrence.");
        const addedKeys: Set<string> = new Set<string>();
        for (const match of matching) {
          for (const key of Object.keys(match.rule.fields)) {
            if (Object.hasOwn(node.shape, key)) throw new TypeError(`Metadata field '${key}' conflicts with an original field.`);
            if (addedKeys.has(key)) throw new TypeError(`Metadata field '${key}' is added by multiple rules at one object occurrence.`);
            addedKeys.add(key);
          }
        }
      }
      for (const [key, child] of Object.entries(node.shape)) {
        const childPath: readonly string[] = [...fieldPath, key];
        for (let ruleIndex = 0; ruleIndex < rules.length; ruleIndex += 1) {
          const rule: AugmentationRule = rules[ruleIndex]!;
          for (let targetIndex = 0; targetIndex < rule.targets.length; targetIndex += 1) {
            const target: string = rule.targets[targetIndex]!;
            if (targetMatches(childPath, target) && !terminalHasOnlyObjects(child)) throw new TypeError(`Augmentation target '${target}' does not end at object output(s).`);
          }
        }
        check(child, childPath, insideDefault);
      }
    } else if (node.kind === "array") check(node.item, fieldPath, insideDefault);
    else if (node.kind === "map") check(node.value, fieldPath, insideDefault);
    else if (node.kind === "union") for (const member of node.members) check(member, fieldPath, insideDefault);
    else if (node.kind === "optional" || node.kind === "nullable" || node.kind === "refine") check(node.inner, fieldPath, insideDefault);
    else if (node.kind === "default") check(node.inner, fieldPath, true);
    else if (node.kind === "lazy") check(node.get(), fieldPath, insideDefault);
  };
  check(schema as VvEntryT, [], false);
  for (let ruleIndex = 0; ruleIndex < rules.length; ruleIndex += 1) {
    for (let targetIndex = 0; targetIndex < rules[ruleIndex]!.targets.length; targetIndex += 1) {
      if (!hits.has(`${ruleIndex}:${targetIndex}`)) throw new TypeError(`Augmentation target '${rules[ruleIndex]!.targets[targetIndex]}' does not match an object field path.`);
    }
  }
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

function augmentSchema<
  Schema extends VvSchema<unknown, any, any>,
  const Configuration extends { readonly targets: readonly string[]; readonly fields: Record<string, VvEntryT> } | readonly PathAugmentationRuleT<readonly string[], Record<string, VvEntryT>>[]
>(
  schema: Schema,
  configuration: Configuration
): VvAugmentedSchema<PathAugmentedOutputT<Schema, Configuration>, PathAugmentedInputT<Schema, Configuration>, VVInfer<Schema>> {
  const rules: readonly AugmentationRule[] = normalizeAugmentationRules(configuration as unknown as AugmentationConfiguration);
  ensureAugmentationSupported(schema, rules);
  const projectedOriginals: WeakMap<object, VVInfer<Schema>> = new WeakMap<object, VVInfer<Schema>>();
  const augmentedSchema = z.unknown().transform((input: unknown, ctx: z.RefinementCtx): unknown => {
    const context: AugmentationContext = { rules, metadataByInput: new Map<object, Map<string, Record<string, unknown>>>() };
    const originalView: z.ZodType = buildOriginalView(schema as VvEntryT, context, [], []);
    const parsed: z.ZodSafeParseResult<unknown> = originalView.safeParse(input);
    if (!parsed.success) {
      mergeIssues(ctx, parsed.error.issues);
      return z.NEVER;
    }
    const originalValue: VVInfer<Schema> = parsed.data as VVInfer<Schema>;
    const augmented: AugmentedValueResult = attachAugmentedOutput(schema, originalValue, input, context, ctx, []);
    if (!augmented.success || typeof augmented.value !== "object" || augmented.value === null) return z.NEVER;
    projectedOriginals.set(augmented.value, originalValue);
    return protectParsedOutput(augmented.value);
  });
  const projectOriginal = (snapshot: unknown): VVInfer<Schema> => {
    if (typeof snapshot !== "object" || snapshot === null) throw new TypeError("Only an output parsed by this augmented schema can be projected.");
    const original: VVInfer<Schema> | undefined = projectedOriginals.get(snapshot);
    if (original === undefined) throw new TypeError("Only an output parsed by this augmented schema can be projected.");
    return original;
  };
  const augmentedApi: ObjectSchemaApi = {
    is(value: unknown): boolean {
      return isCompatibleAugmentedOutput(value, runtimeInfoOf(schema as VvEntryT), rules);
    },
  };
  return wrap(augmentedSchema, augmentedApi, undefined, projectOriginal) as unknown as VvAugmentedSchema<PathAugmentedOutputT<Schema, Configuration>, PathAugmentedInputT<Schema, Configuration>, VVInfer<Schema>>;
}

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
