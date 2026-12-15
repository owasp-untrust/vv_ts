import type { DisclosurePolicy } from "../zod/DisclosurePolicy.js";
import { ValidatedString } from "../zod/ValidatedValue.js";

/** Abstract technical base for domain values containing single-line Unicode text. */
export abstract class SingleLineUnicode<D extends DisclosurePolicy<string, unknown>> extends ValidatedString<D> {
  protected constructor(value: string, minimumLength: number, maximumLength: number, disclosure: D) {
    super(value, minimumLength, maximumLength, disclosure);
  }

  protected normalizeOrUndefine(value: string): string | undefined {
    return hasWellFormedUnicodeWithoutDisallowedControls(value, false, false) ? value : undefined;
  }

  protected validityDescription(): string {
    return "Single-line text must not contain control characters, line breaks, or malformed UTF-16.";
  }
}

/** Abstract technical base for multiline Unicode domain values. */
export abstract class MultilineUnicode<D extends DisclosurePolicy<string, unknown>> extends ValidatedString<D> {
  protected constructor(value: string, minimumLength: number, maximumLength: number, disclosure: D) {
    super(value, minimumLength, maximumLength, disclosure);
  }

  protected normalizeOrUndefine(value: string): string | undefined {
    const canonicalized: string = value.replace(/\r\n?/gu, "\n");
    return hasWellFormedUnicodeWithoutDisallowedControls(canonicalized, true, this.allowsTab()) ? canonicalized : undefined;
  }

  protected allowsTab(): boolean {
    return false;
  }

  protected validityDescription(): string {
    return "Multiline text must not contain disallowed control characters or malformed UTF-16.";
  }
}

/** Abstract technical base for multiline Unicode domain values that permit tabs. */
export abstract class MultilineUnicodeWithTabs<D extends DisclosurePolicy<string, unknown>> extends MultilineUnicode<D> {
  protected override allowsTab(): boolean {
    return true;
  }
}

function hasWellFormedUnicodeWithoutDisallowedControls(value: string, allowLineFeed: boolean, allowTab: boolean): boolean {
  for (let index: number = 0; index < value.length; index += 1) {
    const codeUnit: number = value.charCodeAt(index);
    if (codeUnit >= 0xd800 && codeUnit <= 0xdbff) {
      if (index + 1 >= value.length) return false;
      const nextCodeUnit: number = value.charCodeAt(index + 1);
      if (nextCodeUnit < 0xdc00 || nextCodeUnit > 0xdfff) return false;
      index += 1;
      continue;
    }
    if (codeUnit >= 0xdc00 && codeUnit <= 0xdfff) return false;
    const isControl: boolean = codeUnit <= 0x1f || codeUnit >= 0x7f && codeUnit <= 0x9f;
    if (isControl && !(allowLineFeed && codeUnit === 0x0a) && !(allowTab && codeUnit === 0x09)) return false;
  }
  return true;
}
