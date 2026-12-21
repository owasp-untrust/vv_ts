import { JsonExposed } from "./JsonExposed.js";
import { JsonMap } from "./JsonMap.js";
import { ValidatedValue } from "./ValidatedValue.js";

type SeenPairsT = readonly (readonly [object, object])[];

/** Structural equality for bounded VV collections. Unsupported runtime objects use reference equality. */
// needed by dedup
export function deepEqualVV(left: unknown, right: unknown): boolean {
  return equal(left, right, []);
}

function equal(left: unknown, right: unknown, seen: SeenPairsT): boolean {
  if (Object.is(left, right)) return true;
  if (ValidatedValue.isValidatedValue(left)) return equal(left.exposeUnchecked(), right, seen);
  if (ValidatedValue.isValidatedValue(right)) return equal(left, right.exposeUnchecked(), seen);
  if (JsonExposed.isJsonExposed(left)) return equal(left.exposeUnchecked(), right, seen);
  if (JsonExposed.isJsonExposed(right)) return equal(left, right.exposeUnchecked(), seen);
  if (!isObjectValue(left) || !isObjectValue(right)) return false;

  const prior: readonly [object, object] | undefined = seen.find((pair: readonly [object, object]): boolean => pair[0] === left || pair[1] === right);
  if (prior) return prior[0] === left && prior[1] === right;
  const withCurrent: SeenPairsT = [...seen, [left, right] as const];

  if (Array.isArray(left) || Array.isArray(right)) return equalArrays(left, right, withCurrent);
  if (left instanceof JsonMap || right instanceof JsonMap) return left instanceof JsonMap && right instanceof JsonMap && equalEntries([...left], [...right], withCurrent);
  if (left instanceof Map || right instanceof Map) return left instanceof Map && right instanceof Map && equalEntries([...left], [...right], withCurrent);
  if (left instanceof Set || right instanceof Set) return left instanceof Set && right instanceof Set && equalMembers([...left], [...right], withCurrent);
  if (!isPlainDataObject(left) || !isPlainDataObject(right)) return false;

  const leftKeys: string[] = Object.keys(left);
  const rightKeys: string[] = Object.keys(right);
  return leftKeys.length === rightKeys.length && leftKeys.every((key: string): boolean => Object.hasOwn(right, key) && equal(dataValue(left, key), dataValue(right, key), withCurrent));
}

function isObjectValue(value: unknown): value is object {
  return typeof value === "object" && Boolean(value);
}

function equalArrays(left: unknown, right: unknown, seen: SeenPairsT): boolean {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
  for (let index: number = 0; index < left.length; index += 1) {
    if (!equal(left[index], right[index], seen)) return false;
  }
  return true;
}

function equalEntries(left: readonly (readonly [unknown, unknown])[], right: readonly (readonly [unknown, unknown])[], seen: SeenPairsT): boolean {
  if (left.length !== right.length) return false;
  const unmatched: Set<number> = new Set(right.keys());
  for (const [leftKey, leftValue] of left) {
    let found: boolean = false;
    for (const index of unmatched) {
      const rightEntry: readonly [unknown, unknown] = right[index]!;
      const rightKey: unknown = rightEntry[0];
      const rightEntryData: unknown = rightEntry[1];
      if (equal(leftKey, rightKey, seen) && equal(leftValue, rightEntryData, seen)) {
        unmatched.delete(index);
        found = true;
        break;
      }
    }
    if (!found) return false;
  }
  return true;
}

function equalMembers(left: readonly unknown[], right: readonly unknown[], seen: SeenPairsT): boolean {
  if (left.length !== right.length) return false;
  const unmatched: Set<number> = new Set(right.keys());
  for (const leftMember of left) {
    let found: boolean = false;
    for (const index of unmatched) {
      if (equal(leftMember, right[index], seen)) {
        unmatched.delete(index);
        found = true;
        break;
      }
    }
    if (!found) return false;
  }
  return true;
}

// UNTRUST-ALLOW-RECORD: Plain JSON objects require a string-keyed object type; Map would change the accepted JSON representation and serialization behavior. Property reads use own data descriptors only.
function isPlainDataObject(value: object): value is Record<string, unknown> {
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype && prototype !== Object.prototype) return false;
  return Object.values(Object.getOwnPropertyDescriptors(value)).every((descriptor: PropertyDescriptor): boolean => "value" in descriptor && descriptor.enumerable === true);
}

// UNTRUST-ALLOW-RECORD: Plain JSON objects require a string-keyed object type; Map would change the accepted JSON representation and serialization behavior. Property reads use own data descriptors only.
function dataValue(dataObject: Record<string, unknown>, key: string): unknown {
  return Object.getOwnPropertyDescriptor(dataObject, key)?.value;
}
