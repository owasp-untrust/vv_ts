import { z } from "zod";
import { deepEqualVV } from "./deepEqualVV.js";
import { type ValidatedValueFactory, type ValidatedValueFactoryOutputT } from "./vvTypes.js";
import { ZodAdapter } from "./ZodAdapter.js";

export type ArrayBoundsT = Readonly<{ min: number; max: number }>;

export const ALLOWDUPS: unique symbol = Symbol("ALLOWDUPS");
export const UNIQUE: unique symbol = Symbol("UNIQUE");

export type ArraySchemaT<S extends z.ZodType> =
  z.ZodType<z.output<S>[], z.input<S>[]>;

export type DuplicatePolicyT<T> =
  | [policy: typeof ALLOWDUPS]
  | [policy: typeof UNIQUE, extractKey?: (value: T) => unknown];

function isValidatedValueFactory<T>(
  value: unknown
): value is ValidatedValueFactory<T> {
  return (
    (typeof value === "object" && value !== null ||
     typeof value === "function") &&
    "tryParse" in value &&
    typeof value.tryParse === "function"
  );
}

// Zod schema overload
export function vvArray<S extends z.ZodType>(
  schema: S,
  bounds: ArrayBoundsT,
  ...policy: DuplicatePolicyT<z.output<S>>
): ArraySchemaT<S>;

// ValidatedValueFactory overload
export function vvArray<F extends ValidatedValueFactory<unknown>>(
  factory: F,
  bounds: ArrayBoundsT,
  ...policy: DuplicatePolicyT<ValidatedValueFactoryOutputT<F>>
): z.ZodType<ValidatedValueFactoryOutputT<F>[], unknown[]>;

// Implementation
export function vvArray<T>(
  schemaOrVvf: z.ZodType<T> | ValidatedValueFactory<T>,
  bounds: ArrayBoundsT,
  ...[policy, extractKey]: DuplicatePolicyT<T>
): z.ZodType<T[], unknown[]> {

  if (
    !Number.isInteger(bounds.min) ||
    !Number.isInteger(bounds.max) ||
    bounds.min < 0 ||
    bounds.max < bounds.min
  ) {
    // UNTRUST-ALLOW-UNLOGGED-THROW: Invalid bounds are caller configuration errors detected before validation begins; logging from this library helper would duplicate the caller's error handling.
    throw new Error("Invalid array bounds");
  }

  if (policy === ALLOWDUPS && extractKey) {
    // UNTRUST-ALLOW-UNLOGGED-THROW: This invalid policy combination is a caller configuration error detected before validation begins; logging from this library helper would duplicate the caller's error handling.
    throw new Error("ALLOWDUPS does not accept a key extractor");
  }

  const schema: z.ZodType<T> =
    isValidatedValueFactory<T>(schemaOrVvf)
      ? z.string().transform((value: string, ctx: z.RefinementCtx): T => ZodAdapter.valueOrIssue(schemaOrVvf.tryParse(value), ctx)) as z.ZodType<T>
      : schemaOrVvf;

  return z.array(schema)
    .min(bounds.min)
    .max(bounds.max)
    .check((ctx: z.core.ParsePayload<T[]>): void => checkDuplicateItems(ctx, policy, extractKey));
}

function checkDuplicateItems<T>(
  ctx: z.core.ParsePayload<T[]>,
  policy: DuplicatePolicyT<T>[0],
  extractKey: ((value: T) => unknown) | undefined
): void {
  if (policy === ALLOWDUPS) return;
  const keys: unknown[] = [];
  for (let index: number = 0; index < ctx.value.length; index += 1) {
    const item: T = ctx.value[index]!;
    const key: unknown = extractKey ? extractKey(item) : item;
    let duplicate: boolean = false;
    for (const previous of keys) {
      if (deepEqualVV(previous, key)) {
        duplicate = true;
        break;
      }
    }
    if (duplicate) {
      ctx.issues.push({
        code: "custom",
        message: "Duplicate array element",
        input: item,
        path: [index],
      });
    }
    keys.push(key);
  }
}
