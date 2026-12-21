import type { DisclosurePolicy } from "./DisclosurePolicy.js";

export class PublicDisclosure implements DisclosurePolicy<string, string> {
  toPublicValue(value: string): string { return value; }
  toPublicRepresentation(value: string): string { return value; }
}

export const PUBLIC: PublicDisclosure = new PublicDisclosure();
