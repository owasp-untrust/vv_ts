import { PUBLIC, PublicDisclosure } from "../zod/PublicDisclosure.js";
import { err, ok, type Result } from "neverthrow";
import { ValidatedValue, ValidationError } from "../zod/ValidatedValue.js";

const IDENTIFIER = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

/** A normalized programming-language-style identifier. */
export class CodingIdentifier extends ValidatedValue<string, PublicDisclosure> {
  // Code identifiers describe structure; they are not inherently personal or secret data.
  private constructor(value: string) { super(value, 1, 100, PUBLIC); }

  static tryParse(input: string): Result<CodingIdentifier, ValidationError> {
    if (input.length < 1 || input.length > 100) return err(new ValidationError(input.length, "out of bounds"));
    const normalized: string = normalizeIdentifier(input);
    if (!normalized) return err(new ValidationError(input, "A coding identifier must start with a letter or underscore and contain only letters, digits, and underscores."));
    return ok(new CodingIdentifier(normalized));
  }

  protected normalizeOrError(value: string): Result<string, ValidationError> {
    const normalized: string = normalizeIdentifier(value);
    return normalized
      ? ok(normalized)
      : err(new ValidationError(value, this.validityDescription()));
  }

  protected isBounded(value: string, minimum: number, maximum: number): boolean {
    return value.length >= minimum && value.length <= maximum;
  }

  protected validityDescription(): string { return "Must start with a letter or underscore and contain only letters, digits, and underscores."; }
}

function normalizeIdentifier(value: string): string {
  const normalized: string = value.normalize("NFC").trim();
  return IDENTIFIER.test(normalized) ? normalized : "";
}
