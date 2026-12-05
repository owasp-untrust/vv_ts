import type { StandardSchemaV1 } from "./StandardSchemaV1.js";

export type CandidateValidationResult<Value> =
  | { readonly success: true; readonly data: Value }
  | { readonly success: false; readonly error: { readonly issues: readonly StandardSchemaV1.Issue[] } };

/**
 * Syntax-validated values that still need an external or asynchronous check.
 * The locally validated primitive is available only to the cross-validation
 * callback; it is not exposed as a value until a final value is minted.
 */
export abstract class CandidateValue<Primitive, FinalValue> {
  readonly #primitive: Primitive;
  readonly #finish: (primitive: Primitive) => FinalValue;

  protected constructor(primitive: Primitive, finish: (primitive: Primitive) => FinalValue) {
    this.#primitive = primitive;
    this.#finish = finish;
  }

  static isCandidateValue(value: unknown): value is CandidateValue<unknown, unknown> {
    return typeof value === "object" && value !== null && #primitive in value && #finish in value;
  }

  crossValidate(check: (candidate: Primitive) => StandardSchemaV1.Issue | null): CandidateValidationResult<FinalValue> {
    const problem: StandardSchemaV1.Issue | null = check(this.#primitive);
    return problem === null
      ? { success: true, data: this.#finish(this.#primitive) }
      : { success: false, error: { issues: [problem] } };
  }

  async crossValidateAsync(check: (candidate: Primitive) => Promise<StandardSchemaV1.Issue | null>): Promise<CandidateValidationResult<FinalValue>> {
    const problem: StandardSchemaV1.Issue | null = await check(this.#primitive);
    return problem === null
      ? { success: true, data: this.#finish(this.#primitive) }
      : { success: false, error: { issues: [problem] } };
  }
}
