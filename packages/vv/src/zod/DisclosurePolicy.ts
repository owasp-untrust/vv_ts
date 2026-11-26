export interface DisclosurePolicy<T, TPublic> {
  toPublicValue(value: T): TPublic;
  toPublicRepresentation(value: T): string;
}
