import type { DisclosurePolicy } from "./DisclosurePolicy.js";

export class RedactedDisclosure implements DisclosurePolicy<string, string> {
  toPublicValue(): string { return "****"; }
  toPublicRepresentation(): string { return "****"; }
}
