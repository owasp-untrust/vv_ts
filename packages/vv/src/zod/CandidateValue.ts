import { err, ok, type Result } from "neverthrow";
import type { StandardSchemaV1 } from "@standard-schema/spec";
import type { VvSafeParseResultT } from "./vvTypes.js";
import type { ValidationError } from "./ValidatedValue.js";

export type CandidateFactoryT = {
  tryParse(input: string): Result<unknown, ValidationError>;
};
export type CandidateFactoryOutputT<F extends CandidateFactoryT> = F extends {
  tryParse(input: string): Result<infer Candidate, ValidationError>;
} ? Candidate : never;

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

  crossValidate(check: (candidate: Primitive) => Result<void, StandardSchemaV1.Issue>): VvSafeParseResultT<FinalValue> {
    const result: Result<void, StandardSchemaV1.Issue> = check(this.#primitive);
    return result.isOk()
      ? { success: true, data: this.#finish(this.#primitive) }
      : { success: false, error: { issues: [result.error] } };
  }

  async crossValidateAsync(check: (candidate: Primitive) => Promise<Result<void, StandardSchemaV1.Issue>>): Promise<VvSafeParseResultT<FinalValue>> {
    const result: Result<void, StandardSchemaV1.Issue> = await check(this.#primitive);
    return result.isOk()
      ? { success: true, data: this.#finish(this.#primitive) }
      : { success: false, error: { issues: [result.error] } };
  }
}
