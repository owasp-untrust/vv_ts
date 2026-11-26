export type ValidationResult<T, TInput> =
  | { readonly success: true; readonly value: T }
  | { readonly success: false; readonly value: TInput; readonly issues: readonly string[] };

export const ValidationResult = {
  success<T, TInput = T>(value: T): ValidationResult<T, TInput> { return { success: true, value }; },
  failure<T, TInput>(value: TInput, issues: readonly string[]): ValidationResult<T, TInput> {
    return { success: false, value, issues: [...issues] };
  }
};
