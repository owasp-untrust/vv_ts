import { JsonMap } from "./JsonMap.js";
import { CandidateValue } from "./CandidateValue.js";
import { JsonExposed } from "./JsonExposed.js";
import { ValidatedValue } from "./ValidatedValue.js";
import {
  outputEvidenceOf,
  runtimeInfoOf,
  type RuntimeSchemaInfo,
  type RuntimeSchemaNode,
} from "./vvRuntime.js";
import type { VvEntryT, VvSchema } from "./vvTypes.js";

export interface RuntimeAugmentationRule {
  readonly targets: readonly string[];
  readonly fields: Readonly<Record<string, VvEntryT>>;
}

interface ComparisonState {
  readonly active: Map<RuntimeSchemaInfo, Set<RuntimeSchemaInfo>>;
}

function state(): ComparisonState {
  return { active: new Map<RuntimeSchemaInfo, Set<RuntimeSchemaInfo>>() };
}

function pairAlreadyActive(source: RuntimeSchemaInfo, target: RuntimeSchemaInfo, current: ComparisonState): boolean {
  const targets: Set<RuntimeSchemaInfo> | undefined = current.active.get(source);
  return targets?.has(target) ?? false;
}

function enterPair(source: RuntimeSchemaInfo, target: RuntimeSchemaInfo, current: ComparisonState): void {
  let targets: Set<RuntimeSchemaInfo> | undefined = current.active.get(source);
  if (!targets) {
    targets = new Set<RuntimeSchemaInfo>();
    current.active.set(source, targets);
  }
  targets.add(target);
}

function leavePair(source: RuntimeSchemaInfo, target: RuntimeSchemaInfo, current: ComparisonState): void {
  const targets: Set<RuntimeSchemaInfo> | undefined = current.active.get(source);
  targets?.delete(target);
  if (targets?.size === 0) current.active.delete(source);
}

function baseNode(info: RuntimeSchemaInfo): RuntimeSchemaNode {
  let current: RuntimeSchemaInfo = info;
  const wrappers: Set<RuntimeSchemaInfo> = new Set<RuntimeSchemaInfo>();
  while (current.node.kind === "refine" || current.node.kind === "optional" || current.node.kind === "nullable" || current.node.kind === "default") {
    if (wrappers.has(current)) return { kind: "leaf" };
    wrappers.add(current);
    current = runtimeInfoOf(current.node.inner as VvEntryT);
  }
  return current.node.kind === "lazy" ? runtimeInfoOf(current.node.get()).node : current.node;
}

function proofIdentities(info: RuntimeSchemaInfo): ReadonlySet<symbol | object> {
  const proofs: Set<symbol | object> = new Set<symbol | object>();
  let current: RuntimeSchemaInfo = info;
  const seen: Set<RuntimeSchemaInfo> = new Set<RuntimeSchemaInfo>();
  while (current.node.kind === "refine" && !seen.has(current)) {
    seen.add(current);
    proofs.add(current.node.proofIdentity);
    current = runtimeInfoOf(current.node.inner as VvEntryT);
  }
  return proofs;
}

function stripRefinementLayers(info: RuntimeSchemaInfo): RuntimeSchemaInfo {
  let current: RuntimeSchemaInfo = info;
  const seen: Set<RuntimeSchemaInfo> = new Set<RuntimeSchemaInfo>();
  while (current.node.kind === "refine" && !seen.has(current)) {
    seen.add(current);
    current = runtimeInfoOf(current.node.inner as VvEntryT);
  }
  return current;
}

function targetAllowsMissing(info: RuntimeSchemaInfo): boolean {
  let current: RuntimeSchemaInfo = info;
  while (current.node.kind === "optional" || current.node.kind === "refine") {
    if (current.node.kind === "optional") return true;
    current = runtimeInfoOf(current.node.inner as VvEntryT);
  }
  return false;
}

function sourceHasRequiredProofs(source: RuntimeSchemaInfo, target: RuntimeSchemaInfo): boolean {
  const earned: ReadonlySet<symbol | object> = proofIdentities(source);
  for (const required of proofIdentities(target)) if (!earned.has(required)) return false;
  return true;
}

function exactBounds(left: { readonly min: number; readonly max: number }, right: { readonly min: number; readonly max: number }): boolean {
  return left.min === right.min && left.max === right.max;
}

function sameArrayPolicy(source: Extract<RuntimeSchemaNode, { kind: "array" }>, target: Extract<RuntimeSchemaNode, { kind: "array" }>): boolean {
  if (source.policy[0] !== target.policy[0]) return false;
  return Object.is(source.selectorIdentity, target.selectorIdentity);
}

function schemaCanOutput(info: RuntimeSchemaInfo, value: unknown, seen: Set<RuntimeSchemaInfo> = new Set()): boolean {
  if (seen.has(info)) return true;
  seen.add(info);
  const node = info.node;
  if (node.kind === "refine" || node.kind === "optional" || node.kind === "nullable" || node.kind === "default") {
    if (node.kind === "optional" && value === undefined) return true;
    if (node.kind === "nullable" && value === null) return true;
    return schemaCanOutput(runtimeInfoOf(node.inner as VvEntryT), value, seen);
  }
  if (node.kind === "lazy") return schemaCanOutput(runtimeInfoOf(node.get()), value, seen);
  if (node.kind === "enum") return node.values.includes(value);
  if (node.kind === "union") return node.members.some((member: VvEntryT) => schemaCanOutput(runtimeInfoOf(member), value, new Set(seen)));
  if (node.kind === "factory") return true;
  if (node.kind === "object") return typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof JsonMap);
  if (node.kind === "array") return Array.isArray(value);
  if (node.kind === "map") return value instanceof JsonMap;
  return false;
}

function contractsCompatible(source: RuntimeSchemaInfo, target: RuntimeSchemaInfo, current: ComparisonState): boolean {
  if (!sourceHasRequiredProofs(source, target)) return false;
  const sourceBase: RuntimeSchemaInfo = stripRefinementLayers(source);
  const targetBase: RuntimeSchemaInfo = stripRefinementLayers(target);
  if (sourceBase !== source || targetBase !== target) return contractsCompatible(sourceBase, targetBase, current);
  if (pairAlreadyActive(source, target, current)) return true;
  enterPair(source, target, current);
  try {
    const sourceNode: RuntimeSchemaNode = source.node;
    const targetNode: RuntimeSchemaNode = target.node;

    if (sourceNode.kind === "augmented") return contractsCompatible(stripRefinementLayers(sourceNode.inner), target, current);
    if (targetNode.kind === "augmented") return false;
    if (sourceNode.kind === "exposed") return targetNode.kind === "exposed" && contractsCompatible(runtimeInfoOf(sourceNode.inner as VvEntryT), runtimeInfoOf(targetNode.inner as VvEntryT), current);
    if (targetNode.kind === "exposed") return false;
    if (sourceNode.kind === "lazy") return contractsCompatible(runtimeInfoOf(sourceNode.get()), target, current);
    if (targetNode.kind === "lazy") return contractsCompatible(source, runtimeInfoOf(targetNode.get()), current);

    if (sourceNode.kind === "optional") {
      if (targetNode.kind === "optional") return contractsCompatible(runtimeInfoOf(sourceNode.inner as VvEntryT), runtimeInfoOf(targetNode.inner as VvEntryT), current);
      return false;
    }
    if (targetNode.kind === "optional") return contractsCompatible(source, runtimeInfoOf(targetNode.inner as VvEntryT), current);
    if (sourceNode.kind === "nullable") {
      if (targetNode.kind === "nullable") return contractsCompatible(runtimeInfoOf(sourceNode.inner as VvEntryT), runtimeInfoOf(targetNode.inner as VvEntryT), current);
      return false;
    }
    if (targetNode.kind === "nullable") return contractsCompatible(source, runtimeInfoOf(targetNode.inner as VvEntryT), current);
    if (sourceNode.kind === "default") return contractsCompatible(runtimeInfoOf(sourceNode.inner as VvEntryT), target, current);
    if (targetNode.kind === "default") return contractsCompatible(source, runtimeInfoOf(targetNode.inner as VvEntryT), current);

    if (sourceNode.kind === "union") {
      return sourceNode.members.every((member: VvEntryT) =>
        targetNode.kind === "union"
          ? targetNode.members.some((candidate: VvEntryT) => contractsCompatible(runtimeInfoOf(member), runtimeInfoOf(candidate), current))
          : contractsCompatible(runtimeInfoOf(member), target, current));
    }
    if (targetNode.kind === "union") return targetNode.members.some((candidate: VvEntryT) => contractsCompatible(source, runtimeInfoOf(candidate), current));

    if (sourceNode.kind !== targetNode.kind) return false;
    if (sourceNode.kind === "enum" && targetNode.kind === "enum") return sourceNode.values.every((value: unknown) => targetNode.values.includes(value));
    if (sourceNode.kind === "factory" && targetNode.kind === "factory") return sourceNode.factory === targetNode.factory;
    if (sourceNode.kind === "object" && targetNode.kind === "object") {
      for (const [key, targetEntry] of Object.entries(targetNode.shape)) {
        const sourceEntry: VvEntryT | undefined = sourceNode.shape[key];
        if (sourceEntry === undefined) {
          if (!targetAllowsMissing(runtimeInfoOf(targetEntry))) return false;
          continue;
        }
        if (!targetAllowsMissing(runtimeInfoOf(targetEntry)) && targetAllowsMissing(runtimeInfoOf(sourceEntry))) return false;
        if (!contractsCompatible(runtimeInfoOf(sourceEntry), runtimeInfoOf(targetEntry), current)) return false;
      }
      return true;
    }
    if (sourceNode.kind === "array" && targetNode.kind === "array") {
      return exactBounds(sourceNode.bounds, targetNode.bounds)
        && sameArrayPolicy(sourceNode, targetNode)
        && contractsCompatible(runtimeInfoOf(sourceNode.item), runtimeInfoOf(targetNode.item), current);
    }
    if (sourceNode.kind === "map" && targetNode.kind === "map") {
      return exactBounds(sourceNode.bounds, targetNode.bounds)
        && contractsCompatible(runtimeInfoOf(sourceNode.key), runtimeInfoOf(targetNode.key), current)
        && contractsCompatible(runtimeInfoOf(sourceNode.value), runtimeInfoOf(targetNode.value), current);
    }
    return sourceNode.kind === "leaf" && targetNode.kind === "leaf" && source === target;
  } finally {
    leavePair(source, target, current);
  }
}

function selectedSourceForUnion(source: Extract<RuntimeSchemaNode, { kind: "union" }>, value: unknown): readonly RuntimeSchemaInfo[] {
  if (typeof value === "object" && value !== null) {
    const evidence: RuntimeSchemaInfo | undefined = outputEvidenceOf(value);
    if (evidence) {
      const represented: boolean = source.members.some((member: VvEntryT) => contractsCompatible(runtimeInfoOf(member), evidence, state()));
      if (represented) return [evidence];
    }
  }
  const candidates: RuntimeSchemaInfo[] = source.members
    .map((member: VvEntryT) => runtimeInfoOf(member))
    .filter((memberInfo: RuntimeSchemaInfo) => schemaCanOutput(memberInfo, value));
  return candidates;
}

function valueMatches(source: RuntimeSchemaInfo, target: RuntimeSchemaInfo, value: unknown, current: ComparisonState): boolean {
  if (source.node.kind === "union") {
    const candidates: readonly RuntimeSchemaInfo[] = selectedSourceForUnion(source.node, value);
    return candidates.length > 0 && candidates.every((candidate: RuntimeSchemaInfo) => valueMatches(candidate, target, value, current));
  }
  if (!sourceHasRequiredProofs(source, target)) return false;
  const sourceBase: RuntimeSchemaInfo = stripRefinementLayers(source);
  const targetBase: RuntimeSchemaInfo = stripRefinementLayers(target);
  if (sourceBase !== source || targetBase !== target) return valueMatches(sourceBase, targetBase, value, current);
  const sourceNode = source.node;
  const targetNode = target.node;

  if (sourceNode.kind === "augmented") return valueMatches(stripRefinementLayers(sourceNode.inner), target, value, current);
  if (targetNode.kind === "augmented") return false;
  if (sourceNode.kind === "exposed") {
    return targetNode.kind === "exposed"
      && JsonExposed.isJsonExposed(value)
      && valueMatches(runtimeInfoOf(sourceNode.inner as VvEntryT), runtimeInfoOf(targetNode.inner as VvEntryT), value, current);
  }
  if (targetNode.kind === "exposed") return false;
  if (sourceNode.kind === "lazy") return valueMatches(runtimeInfoOf(sourceNode.get()), target, value, current);
  if (targetNode.kind === "lazy") return valueMatches(source, runtimeInfoOf(targetNode.get()), value, current);

  if (sourceNode.kind === "optional") {
    if (value === undefined) return targetNode.kind === "optional";
    return valueMatches(runtimeInfoOf(sourceNode.inner as VvEntryT), targetNode.kind === "optional" ? runtimeInfoOf(targetNode.inner as VvEntryT) : target, value, current);
  }
  if (targetNode.kind === "optional") {
    if (value === undefined) return true;
    return valueMatches(source, runtimeInfoOf(targetNode.inner as VvEntryT), value, current);
  }
  if (sourceNode.kind === "nullable") {
    if (value === null) return targetNode.kind === "nullable";
    return valueMatches(runtimeInfoOf(sourceNode.inner as VvEntryT), targetNode.kind === "nullable" ? runtimeInfoOf(targetNode.inner as VvEntryT) : target, value, current);
  }
  if (targetNode.kind === "nullable") {
    if (value === null) return true;
    return valueMatches(source, runtimeInfoOf(targetNode.inner as VvEntryT), value, current);
  }
  if (sourceNode.kind === "default") return valueMatches(runtimeInfoOf(sourceNode.inner as VvEntryT), target, value, current);
  if (targetNode.kind === "default") return valueMatches(source, runtimeInfoOf(targetNode.inner as VvEntryT), value, current);

  if (targetNode.kind === "union") return targetNode.members.some((candidate: VvEntryT) => valueMatches(source, runtimeInfoOf(candidate), value, current));

  if (sourceNode.kind !== targetNode.kind) return false;
  if (sourceNode.kind === "enum" && targetNode.kind === "enum") return sourceNode.values.includes(value) && targetNode.values.includes(value);
  if (sourceNode.kind === "factory" && targetNode.kind === "factory") {
    if (sourceNode.factory !== targetNode.factory) return false;
    if (typeof value !== "object" || value === null) return true;
    return ValidatedValue.isValidatedValue(value) || CandidateValue.isCandidateValue(value);
  }
  if (sourceNode.kind === "object" && targetNode.kind === "object") {
    if (typeof value !== "object" || value === null || Array.isArray(value) || value instanceof JsonMap || !Object.isFrozen(value)) return false;
    const descriptorEvidence: RuntimeSchemaInfo | undefined = outputEvidenceOf(value);
    if (!descriptorEvidence) return false;
    if (pairAlreadyActive(source, target, current)) return true;
    enterPair(source, target, current);
    try {
      for (const [key, targetEntry] of Object.entries(targetNode.shape)) {
        const descriptor: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(value, key);
        if (!descriptor) {
          if (targetAllowsMissing(runtimeInfoOf(targetEntry))) continue;
          return false;
        }
        if (!("value" in descriptor)) return false;
        const sourceEntry: VvEntryT | undefined = sourceNode.shape[key];
        const actualChildEvidence: RuntimeSchemaInfo | undefined = typeof descriptor.value === "object" && descriptor.value !== null
          ? outputEvidenceOf(descriptor.value)
          : undefined;
        if (sourceEntry === undefined) {
          if (!actualChildEvidence || !valueMatches(actualChildEvidence, runtimeInfoOf(targetEntry), descriptor.value, current)) return false;
          continue;
        }
        const declaredSource: RuntimeSchemaInfo = runtimeInfoOf(sourceEntry);
        if (actualChildEvidence && !valueMatches(actualChildEvidence, declaredSource, descriptor.value, current)) return false;
        const actualSource: RuntimeSchemaInfo = actualChildEvidence ?? declaredSource;
        if (!valueMatches(actualSource, runtimeInfoOf(targetEntry), descriptor.value, current)) return false;
      }
      return true;
    } finally {
      leavePair(source, target, current);
    }
  }
  if (sourceNode.kind === "array" && targetNode.kind === "array") {
    if (!Array.isArray(value) || !Object.isFrozen(value) || !exactBounds(sourceNode.bounds, targetNode.bounds) || !sameArrayPolicy(sourceNode, targetNode)) return false;
    if (!contractsCompatible(runtimeInfoOf(sourceNode.item), runtimeInfoOf(targetNode.item), current)) return false;
    for (const entry of value) {
      const declaredInfo: RuntimeSchemaInfo = runtimeInfoOf(sourceNode.item);
      const actualEvidence: RuntimeSchemaInfo | undefined = typeof entry === "object" && entry !== null ? outputEvidenceOf(entry) : undefined;
      if (actualEvidence && !valueMatches(actualEvidence, declaredInfo, entry, current)) return false;
      const actualInfo: RuntimeSchemaInfo = actualEvidence ?? declaredInfo;
      if (!valueMatches(actualInfo, runtimeInfoOf(targetNode.item), entry, current)) return false;
    }
    return true;
  }
  if (sourceNode.kind === "map" && targetNode.kind === "map") {
    if (!(value instanceof JsonMap) || !Object.isFrozen(value) || !exactBounds(sourceNode.bounds, targetNode.bounds)) return false;
    if (!contractsCompatible(runtimeInfoOf(sourceNode.key), runtimeInfoOf(targetNode.key), current)
      || !contractsCompatible(runtimeInfoOf(sourceNode.value), runtimeInfoOf(targetNode.value), current)) return false;
    for (const [key, entry] of value) {
      if (!valueMatches(runtimeInfoOf(sourceNode.key), runtimeInfoOf(targetNode.key), key, current)) return false;
      const declaredInfo: RuntimeSchemaInfo = runtimeInfoOf(sourceNode.value);
      const actualEvidence: RuntimeSchemaInfo | undefined = typeof entry === "object" && entry !== null ? outputEvidenceOf(entry) : undefined;
      if (actualEvidence && !valueMatches(actualEvidence, declaredInfo, entry, current)) return false;
      const actualInfo: RuntimeSchemaInfo = actualEvidence ?? declaredInfo;
      if (!valueMatches(actualInfo, runtimeInfoOf(targetNode.value), entry, current)) return false;
    }
    return true;
  }
  return sourceNode.kind === "leaf" && targetNode.kind === "leaf" && source === target;
}

export function isCompatibleOutput(value: unknown, target: RuntimeSchemaInfo): boolean {
  if (typeof value !== "object" || value === null) return false;
  const source: RuntimeSchemaInfo | undefined = outputEvidenceOf(value);
  if (!source) return false;
  if (Array.isArray(value) || value instanceof JsonMap) return false;
  const targetNode: RuntimeSchemaNode = baseNode(target);
  if (targetNode.kind !== "object") return false;
  return valueMatches(source, target, value, state());
}

function augmentationMatchesPath(path: readonly string[], target: string): boolean {
  const absolute: boolean = target.startsWith(".");
  const parts: readonly string[] = target === "." ? [] : (absolute ? target.slice(1) : target).split(".");
  if (path.length < parts.length || (absolute && path.length !== parts.length)) return false;
  const offset: number = path.length - parts.length;
  return parts.every((part: string, index: number) => path[offset + index] === part);
}

function augmentationFieldsAt(path: readonly string[], rules: readonly RuntimeAugmentationRule[]): Readonly<Record<string, VvEntryT>> | undefined {
  const fields: Record<string, VvEntryT> = {};
  let matched = false;
  for (const rule of rules) {
    if (rule.targets.some((target: string) => augmentationMatchesPath(path, target))) {
      Object.assign(fields, rule.fields);
      matched = true;
    }
  }
  return matched ? fields : undefined;
}

function augmentedNodeMatches(
  info: RuntimeSchemaInfo,
  value: unknown,
  fieldPath: readonly string[],
  rules: readonly RuntimeAugmentationRule[],
  active: Set<string>
): boolean {
  if (typeof value !== "object" || value === null) return true;
  const activeKey: string = `${fieldPath.join("\u0000")}\u0002${String(info.node.kind)}`;
  if (active.has(activeKey)) return true;
  active.add(activeKey);
  try {
    const node: RuntimeSchemaNode = info.node;
    if (node.kind === "refine" || node.kind === "optional" || node.kind === "nullable" || node.kind === "default") {
      if (node.kind === "optional" && value === undefined) return true;
      if (node.kind === "nullable" && value === null) return true;
      return augmentedNodeMatches(runtimeInfoOf(node.inner as VvEntryT), value, fieldPath, rules, active);
    }
    if (node.kind === "lazy") return augmentedNodeMatches(runtimeInfoOf(node.get()), value, fieldPath, rules, active);
    if (node.kind === "union") {
      const evidence: RuntimeSchemaInfo | undefined = typeof value === "object" && value !== null ? outputEvidenceOf(value) : undefined;
      const augmentedInner: RuntimeSchemaInfo | undefined = evidence?.node.kind === "augmented" ? evidence.node.inner : undefined;
      const selected: VvEntryT | undefined = augmentedInner
        ? node.members.find((member: VvEntryT) => contractsCompatible(runtimeInfoOf(member), augmentedInner, state()))
        : undefined;
      const candidates: readonly RuntimeSchemaInfo[] = selected
        ? [runtimeInfoOf(selected)]
        : selectedSourceForUnion(node, value);
      return candidates.length > 0 && candidates.every((candidate) => augmentedNodeMatches(candidate, value, fieldPath, rules, active));
    }
    if (node.kind === "array") {
      if (!Array.isArray(value)) return true;
      return value.every((entry) => augmentedNodeMatches(runtimeInfoOf(node.item), entry, fieldPath, rules, active));
    }
    if (node.kind === "map") {
      if (!(value instanceof JsonMap)) return true;
      return [...value].every(([, entry]) => augmentedNodeMatches(runtimeInfoOf(node.value), entry, fieldPath, rules, active));
    }
    if (node.kind !== "object" || Array.isArray(value) || value instanceof JsonMap) return true;
    const evidence: RuntimeSchemaInfo | undefined = outputEvidenceOf(value);
    const expectedFields = augmentationFieldsAt(fieldPath, rules);
    if (expectedFields) {
      if (!evidence || evidence.node.kind !== "augmented") return false;
      if (!contractsCompatible(evidence.node.inner, info, state())) return false;
      for (const [key, expectedSchema] of Object.entries(expectedFields)) {
        const actualSchema: VvEntryT | undefined = evidence.node.fields[key];
        const descriptor: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(value, key);
        if (!actualSchema) return false;
        if (!descriptor && targetAllowsMissing(runtimeInfoOf(expectedSchema))) continue;
        if (!descriptor || !("value" in descriptor)) return false;
        if (!contractsCompatible(runtimeInfoOf(actualSchema), runtimeInfoOf(expectedSchema), state())) return false;
        if (!valueMatches(runtimeInfoOf(actualSchema), runtimeInfoOf(expectedSchema), descriptor.value, state())) return false;
      }
    }
    for (const [key, childSchema] of Object.entries(node.shape)) {
      const descriptor: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor) continue;
      if (!("value" in descriptor)) return false;
      if (!augmentedNodeMatches(runtimeInfoOf(childSchema), descriptor.value, [...fieldPath, key], rules, active)) return false;
    }
    return true;
  } finally {
    active.delete(activeKey);
  }
}

export function isCompatibleAugmentedOutput(value: unknown, target: RuntimeSchemaInfo, rules: readonly RuntimeAugmentationRule[]): boolean {
  if (!isCompatibleOutput(value, target)) return false;
  return augmentedNodeMatches(target, value, [], rules, new Set<string>());
}

