import { JsonExposed } from "./JsonExposed.js";
import { JsonMap } from "./JsonMap.js";
import { ValidatedValue } from "./ValidatedValue.js";

type SeenPairs = readonly (readonly [object, object])[];

/** Structural equality for bounded VV collections. Unsupported runtime objects use reference equality. */
// needed by dedup
export function deepEqualVV(left: unknown, right: unknown): boolean {
  return equal(left, right, []);
}

function equal(left: unknown, right: unknown, seen: SeenPairs): boolean {
  if (Object.is(left, right)) return true;
  if (ValidatedValue.isValidatedValue(left)) return equal(left.exposeUnchecked(), right, seen);
  if (ValidatedValue.isValidatedValue(right)) return equal(left, right.exposeUnchecked(), seen);
  if (JsonExposed.isJsonExposed(left)) return equal(left.exposeUnchecked(), right, seen);
  if (JsonExposed.isJsonExposed(right)) return equal(left, right.exposeUnchecked(), seen);
  if (typeof left !== "object" || left === null || typeof right !== "object" || right === null) return false;

  const prior = seen.find(([knownLeft, knownRight]) => knownLeft === left || knownRight === right);
  if (prior) return prior[0] === left && prior[1] === right;
  const withCurrent = [...seen, [left, right] as const];

  if (Array.isArray(left) || Array.isArray(right)) return Array.isArray(left) && Array.isArray(right) && left.length === right.length && left.every((value, index) => equal(value, right[index], withCurrent));
  if (left instanceof JsonMap || right instanceof JsonMap) return left instanceof JsonMap && right instanceof JsonMap && equalEntries([...left], [...right], withCurrent);
  if (left instanceof Map || right instanceof Map) return left instanceof Map && right instanceof Map && equalEntries([...left], [...right], withCurrent);
  if (left instanceof Set || right instanceof Set) return left instanceof Set && right instanceof Set && equalMembers([...left], [...right], withCurrent);
  if (!isPlainDataObject(left) || !isPlainDataObject(right)) return false;

  const leftKeys = Object.keys(left); const rightKeys = Object.keys(right);
  return leftKeys.length === rightKeys.length && leftKeys.every(key => Object.hasOwn(right, key) && equal(dataValue(left, key), dataValue(right, key), withCurrent));
}

function equalEntries(left: readonly (readonly [unknown, unknown])[], right: readonly (readonly [unknown, unknown])[], seen: SeenPairs): boolean {
  if (left.length !== right.length) return false;
  const unmatched = new Set(right.keys());
  return left.every(([leftKey, leftValue]) => {
    for (const index of unmatched) {
      const [rightKey, rightValue] = right[index]!;
      if (equal(leftKey, rightKey, seen) && equal(leftValue, rightValue, seen)) { unmatched.delete(index); return true; }
    }
    return false;
  });
}

function equalMembers(left: readonly unknown[], right: readonly unknown[], seen: SeenPairs): boolean {
  if (left.length !== right.length) return false;
  const unmatched = new Set(right.keys());
  return left.every(value => { for (const index of unmatched) if (equal(value, right[index], seen)) { unmatched.delete(index); return true; } return false; });
}

function isPlainDataObject(value: object): value is Record<string, unknown> {
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return false;
  return Object.values(Object.getOwnPropertyDescriptors(value)).every(descriptor => "value" in descriptor && descriptor.enumerable);
}
function dataValue(object: Record<string, unknown>, key: string): unknown { return Object.getOwnPropertyDescriptor(object, key)?.value; }
