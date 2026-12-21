import type { DisclosurePolicy } from "../zod/DisclosurePolicy.js";
import { ValidatedRegex } from "../zod/ValidatedValue.js";

/** A printable ASCII string with bounds supplied by the concrete VV type. */
export abstract class PrintableAscii<D extends DisclosurePolicy<string, unknown>>
  extends ValidatedRegex<D>
{
  protected constructor(value: string, disclosure: D) {
    // isBounded() uses the concrete class's min()/max() values instead.
    super(value, 0, Number.MAX_SAFE_INTEGER, disclosure);
  }

  protected abstract min(): number;
  protected abstract max(): number;

  protected override isBounded(value: string, _min: number, _max: number): boolean {
    const minimum: number = this.min();
    const maximum: number = this.max();
    return Number.isSafeInteger(minimum)
      && Number.isSafeInteger(maximum)
      && minimum <= maximum
      && value.length >= minimum
      && value.length <= maximum;
  }

  protected override regexp(): RegExp {
    return /^[\x20-\x7e]+$/;
  }

  protected override validityDescription(): string {
    return "The value must contain only printable ASCII characters and fit its configured length bounds.";
  }
}
