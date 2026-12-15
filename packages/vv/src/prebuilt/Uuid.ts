import { PUBLIC, PublicDisclosure } from "../zod/PublicDisclosure.js";
import { ValidatedRegex } from "../zod/ValidatedValue.js";

// Typical values: "550e8400-e29b-41d4-a716-446655440000", "00000000-0000-0000-0000-000000000000"
export class Uuid extends ValidatedRegex<PublicDisclosure> {
  public constructor(value: string) { super(value, 36, 36, PUBLIC); }

  protected regexp(): RegExp {
    return /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu;
  }

  protected validityDescription(): string {
    return "UUID must use the canonical 8-4-4-4-12 hexadecimal representation.";
  }
}
