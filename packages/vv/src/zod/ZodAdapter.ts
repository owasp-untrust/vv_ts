import { z } from "zod";
import type { Result } from "neverthrow";
import { JsonMap, type JsonMapKey } from "./JsonMap.js";
import type { ValidationError } from "./ValidatedValue.js";

export interface RecordMapBounds {
  readonly min: number;
  readonly max: number;
}

// UNTRUST-ALLOW-RECORD: Record input is the standard Zod and JSON string-keyed object representation; changing it to Map would break schema input and serialization contracts.
type RecordInputT<Value> = Record<string, Value>;

export interface ZodAdapterApi {
  valueOrIssue<Value>(result: Result<Value, ValidationError>, ctx: z.RefinementCtx): Value;
  recordMap<Key extends JsonMapKey, Value>(keySchema: z.ZodType<Key>, valueSchema: z.ZodType<Value>, bounds: RecordMapBounds): z.ZodType<JsonMap<Key, Value>, unknown>;
}

export const ZodAdapter: ZodAdapterApi = {
  valueOrIssue<T>(result: Result<T, ValidationError>, ctx: z.RefinementCtx): T {
    if (result.isOk()) return result.value;
    ctx.addIssue({
      code: "custom",
      message: result.error.message,
      input: result.error.input,
    });
    return z.NEVER;
  },

  recordMap<K extends JsonMapKey, V>(keySchema: z.ZodType<K>, valueSchema: z.ZodType<V>, bounds: RecordMapBounds) {
    if (!Number.isInteger(bounds.min) || !Number.isInteger(bounds.max) || bounds.min < 0 || bounds.max < bounds.min) {
      // UNTRUST-ALLOW-UNLOGGED-THROW: Invalid bounds are a caller configuration error detected synchronously before parsing; logging inside this reusable library adapter would duplicate the caller's error handling.
      throw new Error("Invalid record map bounds");
    }

    const recordSchema: z.ZodType<RecordInputT<V>, RecordInputT<z.input<typeof valueSchema>>> = z.record(z.string(), valueSchema);
    const boundedRecordSchema: z.ZodType<RecordInputT<V>, unknown> = z.unknown()
      .superRefine((input, ctx) => validateRecordBounds(input, ctx, bounds))
      .pipe(recordSchema);

    return boundedRecordSchema.transform((record: RecordInputT<V>, ctx: z.RefinementCtx): JsonMap<K, V> =>
      Object.freeze(transformRecordMap(record, ctx, keySchema)) as JsonMap<K, V>
    ) as unknown as z.ZodType<JsonMap<K, V>, RecordInputT<z.input<typeof valueSchema>>>;
  }
};

function transformRecordMap<K extends JsonMapKey, V>(
  record: RecordInputT<V>,
  ctx: z.RefinementCtx,
  keySchema: z.ZodType<K>
): JsonMap<K, V> {
  const map: JsonMap<K, V> = new JsonMap<K, V>();
  let hasIssue: boolean = false;
  for (const [rawKey, value] of Object.entries(record)) {
    const parsed: z.ZodSafeParseResult<K> = keySchema.safeParse(rawKey);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        ctx.addIssue({
          code: "custom",
          message: issue.message,
          input: issue.input,
          path: [rawKey, ...issue.path],
        });
      }
      hasIssue = true;
      continue;
    }
    const key: K = parsed.data;
    if (map.hasCanonical(key.exposeUnchecked())) {
      ctx.addIssue({
        code: "custom",
        message: "Duplicate normalized key",
        input: rawKey,
        path: [rawKey],
      });
      hasIssue = true;
      continue;
    }
    map.set(key, value);
  }
  return hasIssue ? z.NEVER : map;
}

function validateRecordBounds(input: unknown, ctx: z.RefinementCtx, bounds: RecordMapBounds): void {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    ctx.addIssue({ code: "custom", message: "Expected a record." });
    return;
  }

  let size = 0;
  for (const key of Object.keys(input)) {
    size += 1;
    if (size > bounds.max) break;
  }
  if (size < bounds.min || size > bounds.max) {
    ctx.addIssue({
      code: "custom",
      message: "The record size is outside the allowed range.",
      // WARNING: Do NOT pass original value as "input:" - if it's very big this could lead to DoS
      input: size,
    });
  }
}
