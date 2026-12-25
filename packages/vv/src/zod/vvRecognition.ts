import { JsonMap } from "./JsonMap.js";
import { CandidateValue } from "./CandidateValue.js";
import { JsonExposed } from "./JsonExposed.js";
import { ValidatedValue } from "./ValidatedValue.js";
import { outputEvidenceOf, runtimeInfoOf, type RuntimeSchemaInfo, type RuntimeSchemaNode } from "./vvRuntime.js";
import type { VvEntryT } from "./vvTypes.js";

export interface RuntimeAugmentationRule {
  readonly targets: readonly string[];
  readonly fields: Readonly<Record<string, VvEntryT>>;
}

type Info = RuntimeSchemaInfo;
type Node = RuntimeSchemaNode;
type State = Map<Info, Set<Info>>;
type ValueCheck = { readonly value: unknown };
const state = (): State => new Map();
const inner = (node: { readonly inner: unknown }): Info => runtimeInfoOf(node.inner as VvEntryT);
const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;
const evidenceOf = (value: unknown): Info | undefined => isObject(value) ? outputEvidenceOf(value) : undefined;
const isRecord = (value: unknown): value is object => isObject(value) && !Array.isArray(value) && !(value instanceof JsonMap);

function withPair(source: Info, target: Info, current: State, compare: () => boolean): boolean {
  let targets = current.get(source);
  if (targets?.has(target)) return true;
  if (!targets) current.set(source, targets = new Set());
  targets.add(target);
  try { return compare(); }
  finally {
    targets.delete(target);
    if (!targets.size) current.delete(source);
  }
}

function refinements(info: Info) {
  const proofs = new Set<symbol | object>(), seen = new Set<Info>();
  while (info.node.kind === "refine" && !seen.has(info)) {
    seen.add(info);
    proofs.add(info.node.proofIdentity);
    info = inner(info.node);
  }
  return { base: info, proofs };
}

function baseNode(info: Info): Node {
  const seen = new Set<Info>();
  while (isWrapper(info.node)) {
    if (seen.has(info)) return { kind: "leaf" };
    seen.add(info);
    info = inner(info.node);
  }
  return info.node.kind === "lazy" ? runtimeInfoOf(info.node.get()).node : info.node;
}

function isWrapper(node: Node): node is Node & { kind: "refine" | "optional" | "nullable" | "default" } {
  return node.kind === "refine" || node.kind === "optional" || node.kind === "nullable" || node.kind === "default";
}

function allowsMissing(info: Info): boolean {
  while (info.node.kind === "refine") info = inner(info.node);
  return info.node.kind === "optional";
}

function schemaCanOutput(info: Info, value: unknown, seen = new Set<Info>()): boolean {
  if (seen.has(info)) return true;
  seen.add(info);
  const node = info.node;
  if (isWrapper(node)) return (node.kind === "optional" && value === undefined)
    || (node.kind === "nullable" && value === null) || schemaCanOutput(inner(node), value, seen);
  switch (node.kind) {
    case "lazy": return schemaCanOutput(runtimeInfoOf(node.get()), value, seen);
    case "enum": return node.values.includes(value);
    case "union": return node.members.some(member => schemaCanOutput(runtimeInfoOf(member), value, new Set(seen)));
    case "factory": return true;
    case "object": return isRecord(value);
    case "array": return Array.isArray(value);
    case "map": return value instanceof JsonMap;
    default: return false;
  }
}

function selectedSourceForUnion(node: Extract<Node, { kind: "union" }>, value: unknown): readonly Info[] {
  const evidence = evidenceOf(value);
  if (evidence && node.members.some(member => contractsCompatible(runtimeInfoOf(member), evidence, state()))) return [evidence];
  return node.members.map(member => runtimeInfoOf(member)).filter(info => schemaCanOutput(info, value));
}

function contractsCompatible(source: Info, target: Info, current: State): boolean {
  return compare(source, target, current);
}
function valueMatches(source: Info, target: Info, value: unknown, current: State): boolean {
  return compare(source, target, current, { value });
}

// Absence of check means compare contracts; { value: undefined } checks an actual value.
function compare(source: Info, target: Info, current: State, check?: ValueCheck): boolean {
  if (check && source.node.kind === "union") {
    const candidates = selectedSourceForUnion(source.node, check.value);
    return candidates.length > 0 && candidates.every(candidate => compare(candidate, target, current, check));
  }
  const s = refinements(source), t = refinements(target);
  for (const proof of t.proofs) if (!s.proofs.has(proof)) return false;
  if (s.base !== source || t.base !== target) return compare(s.base, t.base, current, check);
  const visit = () => compareNodes(source, target, current, check);
  return check ? visit() : withPair(source, target, current, visit);
}

function compareNodes(source: Info, target: Info, current: State, check?: ValueCheck): boolean {
  const s = source.node, t = target.node, value = check?.value;
  const match = (a: Info, b: Info) => compare(a, b, current, check);
  const contract = (a: VvEntryT, b: VvEntryT) => contractsCompatible(runtimeInfoOf(a), runtimeInfoOf(b), current);
  if (s.kind === "augmented") return match(refinements(s.inner).base, target);
  if (t.kind === "augmented") return false;
  if (s.kind === "exposed") return t.kind === "exposed" && (!check || JsonExposed.isJsonExposed(value)) && match(inner(s), inner(t));
  if (t.kind === "exposed") return false;
  if (s.kind === "lazy") return match(runtimeInfoOf(s.get()), target);
  if (t.kind === "lazy") return match(source, runtimeInfoOf(t.get()));
  for (const kind of ["optional", "nullable"] as const) {
    const absent = kind === "optional" ? undefined : null;
    if (s.kind === kind) {
      if (check && value === absent) return t.kind === kind;
      if (t.kind === kind) return match(inner(s), inner(t));
      return !!check && match(inner(s), target);
    }
    if (t.kind === kind) return (!!check && value === absent) || match(source, inner(t));
  }
  if (s.kind === "default") return match(inner(s), target);
  if (t.kind === "default") return match(source, inner(t));
  if (s.kind === "union") return s.members.every(member => t.kind === "union"
    ? t.members.some(candidate => contract(member, candidate)) : match(runtimeInfoOf(member), target));
  if (t.kind === "union") return t.members.some(candidate => match(source, runtimeInfoOf(candidate)));
  if (s.kind === "enum" && t.kind === "enum") return check
    ? s.values.includes(value) && t.values.includes(value) : s.values.every(v => t.values.includes(v));
  if (s.kind === "factory" && t.kind === "factory") return s.factory === t.factory
    && (!check || !isObject(value) || ValidatedValue.isValidatedValue(value) || CandidateValue.isCandidateValue(value));
  if (s.kind === "object" && t.kind === "object") {
    if (check && (!isRecord(value) || !Object.isFrozen(value) || !evidenceOf(value))) return false;
    const fields = () => Object.entries(t.shape).every(([key, entry]) => {
      const to = runtimeInfoOf(entry), from = s.shape[key];
      if (!check) return from === undefined ? allowsMissing(to)
        : (allowsMissing(to) || !allowsMissing(runtimeInfoOf(from))) && contract(from, entry);
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      return descriptor ? "value" in descriptor && childMatches(from, to, descriptor.value, current) : allowsMissing(to);
    });
    return check ? withPair(source, target, current, fields) : fields();
  }
  if (s.kind === "array" && t.kind === "array") {
    if (check && (!Array.isArray(value) || !Object.isFrozen(value))) return false;
    if (!exactBounds(s.bounds, t.bounds) || s.policy[0] !== t.policy[0] || !Object.is(s.selectorIdentity, t.selectorIdentity)
      || !contract(s.item, t.item)) return false;
    if (check && Array.isArray(value)) for (const entry of value) {
      if (!childMatches(s.item, runtimeInfoOf(t.item), entry, current)) return false;
    }
    return true;
  }
  if (s.kind === "map" && t.kind === "map") {
    if (check && (!(value instanceof JsonMap) || !Object.isFrozen(value))) return false;
    if (!exactBounds(s.bounds, t.bounds) || !contract(s.key, t.key) || !contract(s.value, t.value)) return false;
    if (check && value instanceof JsonMap) for (const [key, entry] of value) {
      if (!valueMatches(runtimeInfoOf(s.key), runtimeInfoOf(t.key), key, current)
        || !childMatches(s.value, runtimeInfoOf(t.value), entry, current)) return false;
    }
    return true;
  }
  return s.kind === "leaf" && t.kind === "leaf" && source === target;
}

function exactBounds(a: { readonly min: number; readonly max: number }, b: { readonly min: number; readonly max: number }): boolean {
  return a.min === b.min && a.max === b.max;
}

function childMatches(declared: VvEntryT | undefined, target: Info, value: unknown, current: State): boolean {
  const actual = evidenceOf(value);
  if (declared === undefined) return !!actual && valueMatches(actual, target, value, current);
  const from = runtimeInfoOf(declared);
  return (!actual || valueMatches(actual, from, value, current)) && valueMatches(actual ?? from, target, value, current);
}

export function isCompatibleOutput(value: unknown, target: Info): boolean {
  if (!isObject(value)) return false;
  const source = evidenceOf(value);
  return !!source && isRecord(value) && baseNode(target).kind === "object" && valueMatches(source, target, value, state());
}

function augmentationMatchesPath(path: readonly string[], target: string): boolean {
  const absolute = target.startsWith(".");
  const parts = target === "." ? [] : (absolute ? target.slice(1) : target).split(".");
  const offset = path.length - parts.length;
  return offset >= 0 && (!absolute || offset === 0) && parts.every((part, i) => path[offset + i] === part);
}

function augmentationFieldsAt(path: readonly string[], rules: readonly RuntimeAugmentationRule[]) {
  let fields: Record<string, VvEntryT> | undefined;
  for (const rule of rules) if (rule.targets.some(target => augmentationMatchesPath(path, target))) {
    Object.assign(fields ??= {}, rule.fields);
  }
  return fields;
}

function augmentedNodeMatches(info: Info, value: unknown, path: readonly string[], rules: readonly RuntimeAugmentationRule[], active: Set<string>): boolean {
  if (!isObject(value)) return true;
  const node = info.node, key = `${path.join("\u0000")}\u0002${node.kind}`;
  if (active.has(key)) return true;
  active.add(key);
  const visit = (child: Info, entry: unknown, childPath = path) => augmentedNodeMatches(child, entry, childPath, rules, active);
  try {
    if (isWrapper(node)) return visit(inner(node), value);
    if (node.kind === "lazy") return visit(runtimeInfoOf(node.get()), value);
    if (node.kind === "union") {
      const evidence = evidenceOf(value);
      const base = evidence?.node.kind === "augmented" ? evidence.node.inner : undefined;
      const selected = base && node.members.find(member => contractsCompatible(runtimeInfoOf(member), base, state()));
      const candidates = selected ? [runtimeInfoOf(selected)] : selectedSourceForUnion(node, value);
      return candidates.length > 0 && candidates.every(candidate => visit(candidate, value));
    }
    if (node.kind === "array") return !Array.isArray(value) || value.every(entry => visit(runtimeInfoOf(node.item), entry));
    if (node.kind === "map") return !(value instanceof JsonMap) || [...value].every(([, entry]) => visit(runtimeInfoOf(node.value), entry));
    if (node.kind !== "object" || !isRecord(value)) return true;
    const evidence = evidenceOf(value);
    const fields = augmentationFieldsAt(path, rules);
    if (fields) {
      if (evidence?.node.kind !== "augmented" || !contractsCompatible(evidence.node.inner, info, state())) return false;
      const actual = evidence.node.fields;
      for (const [name, expected] of Object.entries(fields)) {
        const descriptor = Object.getOwnPropertyDescriptor(value, name), entry = actual[name];
        if (!entry) return false;
        const to = runtimeInfoOf(expected);
        if (!descriptor && allowsMissing(to)) continue;
        if (!descriptor || !("value" in descriptor) || !contractsCompatible(runtimeInfoOf(entry), to, state())
          || !valueMatches(runtimeInfoOf(entry), to, descriptor.value, state())) return false;
      }
    }
    return Object.entries(node.shape).every(([name, child]) => {
      const descriptor = Object.getOwnPropertyDescriptor(value, name);
      return !descriptor || "value" in descriptor && visit(runtimeInfoOf(child), descriptor.value, [...path, name]);
    });
  } finally { active.delete(key); }
}

export function isCompatibleAugmentedOutput(value: unknown, target: Info, rules: readonly RuntimeAugmentationRule[]): boolean {
  return isCompatibleOutput(value, target) && augmentedNodeMatches(target, value, [], rules, new Set());
}
