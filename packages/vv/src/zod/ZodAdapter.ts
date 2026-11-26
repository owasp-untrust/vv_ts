import { z } from "zod";
import { JsonMap, type JsonMapKey } from "./JsonMap.js";
import type { ValidationResult } from "./ValidationResult.js";

export interface RecordMapBounds {
  readonly min: number;
  readonly max: number;
}

export const ZodAdapter = {
  valueOrIssue<T, TInput>(result: ValidationResult<T, TInput>, ctx: z.RefinementCtx): T {
    if (result.success) return result.value;
    for (const message of result.issues) ctx.addIssue({ code: "custom", message, input: result.value });
    return z.NEVER as never;
  },

  recordMap<K extends JsonMapKey, V>(keySchema: z.ZodType<K>, valueSchema: z.ZodType<V>, bounds: RecordMapBounds) {
    if (!Number.isInteger(bounds.min) || !Number.isInteger(bounds.max) || bounds.min < 0 || bounds.max < bounds.min) {
      throw new Error("Invalid record map bounds");
    }

    const recordSchema = z.record(z.string(), valueSchema);
    const boundedRecordSchema = recordSchema.check(ctx => {
      const size = Object.keys(ctx.value).length;
      if (size < bounds.min || size > bounds.max) {
        ctx.issues.push({ code: "custom", message: "The record size is outside the allowed range.", input: ctx.value });
      }
    });

    return boundedRecordSchema.transform((record, ctx) => {
      const map = new JsonMap<K, V>();
      let hasIssue = false;
      for (const [rawKey, value] of Object.entries(record)) {
        const parsed = keySchema.safeParse(rawKey);
        if (!parsed.success) {
          for (const issue of parsed.error.issues) ctx.addIssue({ code: "custom", message: issue.message, input: rawKey, path: [rawKey, ...issue.path] });
          hasIssue = true; continue;
        }
        const key = parsed.data;
        if (map.hasCanonical(key.exposeUnchecked())) { ctx.addIssue({ code: "custom", message: "Duplicate normalized key", input: rawKey, path: [rawKey] }); hasIssue = true; continue; }
        map.set(key, value);
      }
      return hasIssue ? z.NEVER : map;
    }) as unknown as z.ZodType<JsonMap<K, V>, Record<string, z.input<typeof valueSchema>>>;
  }
};
