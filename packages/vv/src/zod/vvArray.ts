import { z } from "zod";
import { deepEqualVV } from "./deepEqualVV.js";
import { type ValidatedValueFactory, type ValidatedValueFactoryOutput } from "./vv.js";
import { ZodAdapter } from "./ZodAdapter.js";

export type ArrayBounds = Readonly<{ min: number; max: number }>;

export const ALLOWDUPS: unique symbol = Symbol("ALLOWDUPS");
export const UNIQUE: unique symbol = Symbol("UNIQUE");

export type ArraySchema<S extends z.ZodType> =
  z.ZodType<z.output<S>[], z.input<S>[]>;

export type DuplicatePolicy<T> =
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
  bounds: ArrayBounds,
  ...policy: DuplicatePolicy<z.output<S>>
): ArraySchema<S>;

// ValidatedValueFactory overload
export function vvArray<F extends ValidatedValueFactory<unknown>>(
  factory: F,
  bounds: ArrayBounds,
  ...policy: DuplicatePolicy<ValidatedValueFactoryOutput<F>>
): z.ZodType<ValidatedValueFactoryOutput<F>[], unknown[]>;

// Implementation
export function vvArray<T>(
  schemaOrVvf: z.ZodType<T> | ValidatedValueFactory<T>,
  bounds: ArrayBounds,
  ...[policy, extractKey]: DuplicatePolicy<T>
): z.ZodType<T[], unknown[]> {

  if (
    !Number.isInteger(bounds.min) ||
    !Number.isInteger(bounds.max) ||
    bounds.min < 0 ||
    bounds.max < bounds.min
  ) {
    throw new Error("Invalid array bounds");
  }

  if (policy === ALLOWDUPS && extractKey) {
    throw new Error("ALLOWDUPS does not accept a key extractor");
  }

  const schema: z.ZodType<T> =
    isValidatedValueFactory<T>(schemaOrVvf)
      ? z.string().transform((value, ctx) => ZodAdapter.valueOrIssue(schemaOrVvf.tryParse(value), ctx)) as z.ZodType<T>
      : schemaOrVvf;

  return z.array(schema)
    .min(bounds.min)
    .max(bounds.max)
    .check(ctx => {
      if (policy === ALLOWDUPS) return;

      const keys: unknown[] = [];

      ctx.value.forEach((item, index) => {
        const key = extractKey ? extractKey(item) : item;

        if (keys.some(previous => deepEqualVV(previous, key))) {
          ctx.issues.push({
            code: "custom",
            message: "Duplicate array element",
            input: item,
            path: [index]
          });
        }

        keys.push(key);
      });
    });
}
