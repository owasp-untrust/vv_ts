import { PUBLIC, PublicDisclosure } from "../zod/PublicDisclosure.js";
import { ValidatedValue } from "../zod/ValidatedValue.js";
import { ValidationResult, type ValidationResult as Result } from "../zod/ValidationResult.js";

const IDENTIFIER = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

/** A normalized programming-language-style identifier. */
export class CodingIdentifier extends ValidatedValue<string, PublicDisclosure> {
  // Code identifiers describe structure; they are not inherently personal or secret data.
  private constructor(value: string) { super(value, 1, 100, PUBLIC); }

  static tryParse(input: string): Result<CodingIdentifier, string> {
    const normalized: string | undefined = normalizeIdentifier(input);
    if (!normalized || normalized.length > 100) return ValidationResult.failure(input, ["A coding identifier must be 1 to 100 characters and start with a letter or underscore."]);
    return ValidationResult.success(new CodingIdentifier(normalized));
  }

  protected normalizeOrUndefine(value: string): string | undefined {
    return normalizeIdentifier(value);
  }

  protected isBounded(value: string, minimum: number, maximum: number): boolean {
    return value.length >= minimum && value.length <= maximum;
  }

  protected validityDescription(): string { return "Must start with a letter or underscore and contain only letters, digits, and underscores."; }
}

function normalizeIdentifier(value: string): string | undefined {
  const normalized: string = value.normalize("NFC").trim();
  return IDENTIFIER.test(normalized) ? normalized : undefined;
}
