import type { DisclosurePolicy } from "./DisclosurePolicy.js";
import { ValidationResult } from "./ValidationResult.js";

class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

/** Base class whose private slot is also the runtime authenticity check for VV equality. */
export abstract class ValidatedValue<T, D extends DisclosurePolicy<T, unknown>> {
  readonly #value: T;
  readonly #disclosure: D;

  protected constructor(value: T, min: number, max: number, disclosure: D) {
    if (!this.isBounded(value, min, max)) {
      throw new ValidationError("Value out of bounds");
    }
    const normalized = this.normalizeOrUndefine(value);
    if (normalized === undefined) {
      throw new ValidationError(this.validityDescription());
    }
    this.#value = normalized;
    this.#disclosure = disclosure;
    Object.freeze(this);
  }

  protected abstract normalizeOrUndefine(value: T): T | undefined;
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
  ): ValidationResult<V, string> {
    try {
      return ValidationResult.success(new this(raw));
    } catch (e) {
      if (e instanceof ValidationError)
        return ValidationResult.failure(raw, [e.message]);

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

  protected normalizeOrUndefine(value: string): string | undefined {
    const normalized = value.normalize("NFC");
    if (!this.regexp().test(normalized)) return undefined;
    return normalized;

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

  protected normalizeOrUndefine(value: string): string | undefined {
    const normalized: string = value.normalize("NFC").trim();
    if (!this.regexp().test(normalized)) return undefined;
    return normalized;
  }

  protected abstract regexp(): RegExp;
}

export abstract class ValidatedNumber<D extends DisclosurePolicy<number, unknown>>
  extends ValidatedValue<number, D>
{
  static tryParse<V>(
    this: new (raw: number) => V,
    raw: number
  ): ValidationResult<V, number> {
    try {
      return ValidationResult.success(new this(raw));
    } catch (e) {
      if (e instanceof ValidationError)
        return ValidationResult.failure(raw, [e.message]);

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
