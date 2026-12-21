import type { DisclosurePolicy } from "./DisclosurePolicy.js";
import { err, ok, type Result } from "neverthrow";

export class ValidationError extends Error {
  readonly input: unknown;

  constructor(input: unknown, message: string) {
    super(message);
    this.input = input;
    this.name = "ValidationError";
  }
}

/** Base class whose private slot is also the runtime authenticity check for VV equality. */
export abstract class ValidatedValue<T, D extends DisclosurePolicy<T, unknown>> {
  readonly #value: T;
  readonly #disclosure: D;

  protected constructor(value: T, min: number, max: number, disclosure: D) {
    if (!this.isBounded(value, min, max)) {
      const invalidLength: unknown = typeof value === "string" ? value.length : value;
      // UNTRUST-ALLOW-UNLOGGED-THROW: This is an expected validation failure; tryParse converts it to a Result, so logging at construction would expose invalid user input and duplicate the caller's handling.
      throw new ValidationError(invalidLength, "out of bounds");
    }
    const normalized: Result<T, ValidationError> = this.normalizeOrError(value);
    // UNTRUST-ALLOW-UNLOGGED-THROW: Normalization errors are expected validation failures; tryParse converts them to a Result, and logging them here could expose submitted input.
    if (normalized.isErr()) throw normalized.error;
    this.#value = normalized.value;
    this.#disclosure = disclosure;
    Object.freeze(this);
  }

  protected abstract normalizeOrError(value: T): Result<T, ValidationError>;
  protected abstract isBounded(value: T, min: number, max: number): boolean;
  protected abstract validityDescription() : string;
  
  static isValidatedValue(value: unknown): value is ValidatedValue<unknown, DisclosurePolicy<unknown, unknown>> {
    return typeof value === "object" && value !== null && #value in value;
  }

  exposeUnchecked(): T { return this.#value; }
  toPublicValue(): ReturnType<D["toPublicValue"]> { return this.#disclosure.toPublicValue(this.#value) as ReturnType<D["toPublicValue"]>; }
  toPublicString(): string { return this.#disclosure.toPublicRepresentation(this.#value); }
  toString(): string { return this.toPublicString(); }
  toJSON(): ReturnType<D["toPublicValue"]> { return this.toPublicValue(); }
  [Symbol.toPrimitive](): string { return this.toString(); }
}

export abstract class ValidatedString<D extends DisclosurePolicy<string, unknown>>
  extends ValidatedValue<string, D>
{
  static tryParse<V>(
    this: new (raw: string) => V,
    raw: string
  ): Result<V, ValidationError> {
    try {
      return ok(new this(raw));
    } catch (e) {
      console.error(e instanceof ValidationError ? "Validated string input was rejected." : "Unexpected error while parsing a validated string.");
      if (e instanceof ValidationError)
        return err(e);

      // UNTRUST-ALLOW-UNLOGGED-THROW: Unexpected constructor errors have already been logged with a sanitized classification above; rethrowing preserves the original stack and error for callers.
      throw e;
    }
  }

  protected constructor(value: string, min: number, max: number, disclosure: D) {
    super(value, min, max, disclosure);
  }

  protected isBounded(value: string, min: number, max: number): boolean {
    return value.length >= min && value.length <= max;
  }
}

export abstract class ValidatedRegex<D extends DisclosurePolicy<string, unknown>>
  extends ValidatedString<D>
{
  protected constructor(value: string, min: number, max: number, disclosure: D) {
    super(value, min, max, disclosure);
  }

  protected normalizeOrError(value: string): Result<string, ValidationError> {
    const normalized: string = value.normalize("NFC");
    if (!this.regexp().test(normalized)) return err(new ValidationError(value, this.validityDescription()));
    return ok(normalized);

  }

  protected abstract regexp() : RegExp;
}

/** Regex validated text that is NFC normalized and trimmed before validation. */
export abstract class TrimmedRegex<D extends DisclosurePolicy<string, unknown>>
  extends ValidatedString<D>
{
  protected constructor(value: string, min: number, max: number, disclosure: D) {
    super(value, min, max, disclosure);
  }

  protected normalizeOrError(value: string): Result<string, ValidationError> {
    const normalized: string = value.normalize("NFC").trim();
    if (!this.regexp().test(normalized)) return err(new ValidationError(value, this.validityDescription()));
    return ok(normalized);
  }

  protected abstract regexp(): RegExp;
}

export abstract class ValidatedNumber<D extends DisclosurePolicy<number, unknown>>
  extends ValidatedValue<number, D>
{
  static tryParse<V>(
    this: new (raw: number) => V,
    raw: number
  ): Result<V, ValidationError> {
    try {
      return ok(new this(raw));
    } catch (e) {
      console.error(e instanceof ValidationError ? "Validated number input was rejected." : "Unexpected error while parsing a validated number.");
      if (e instanceof ValidationError)
        return err(e);

      // UNTRUST-ALLOW-UNLOGGED-THROW: Unexpected constructor errors have already been logged with a sanitized classification above; rethrowing preserves the original stack and error for callers.
      throw e;
    }
  }

  protected constructor(value: number, min: number, max: number, disclosure: D) {
    super(value, min, max, disclosure);
  }

  protected isBounded(value: number, min: number, max: number): boolean {
    return value >= min && value <= max;
  }
}
