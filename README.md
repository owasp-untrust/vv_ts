# `@untrust/vv`

VV provides validated domain values and composable request schemas through `@untrust/vv/zod`. Zod 4 performs runtime parsing. VV adds domain value constructors, schema composition, disclosure behavior, and TypeScript inference.

## Import and build

```ts
import {
  CodingIdentifier,
  UNIQUE,
  vv,
  vv_CodingIdentifier,
  type Infer,
  type Input,
} from "@untrust/vv/zod";
```

All public APIs are available from `@untrust/vv/zod`.

Build and verify the package from this repository with:

```sh
npm run build
npm test
```

## Domain values

A VV value class validates and normalizes its input, then returns an immutable named value. Extend `ValidatedString` or `ValidatedNumber` for a domain-specific value, or use a built-in value such as `CodingIdentifier`.

```ts
const parsedIdentifier = CodingIdentifier.tryParse("CustomerName");
if (parsedIdentifier.success) {
  const identifier = parsedIdentifier.value;
  identifier.toPublicString();
}
```

Use `exposeUnchecked()` only when code intentionally needs the underlying primitive. String conversion and JSON serialization use the value's disclosure policy.

## Request schemas

Create schemas with `vv.object`, `vv.array`, and `vv.recordMap`. Use VV value classes or schemas as fields and array items.

```ts
const CreateCustomer = vv.object({
  name: vv_CodingIdentifier,
  tags: vv.array(vv_CodingIdentifier, { min: 1, max: 20 }, UNIQUE),
});

type CreateCustomerOutput = Infer<typeof CreateCustomer>;
type CreateCustomerInput = Input<typeof CreateCustomer>;

const input: CreateCustomerInput = {
  name: "CustomerName",
  tags: ["new"],
};
const customer: CreateCustomerOutput = CreateCustomer.parse(input);
```

Schemas expose `parse`, `safeParse`, `optional()`, `nullable()`, and `default()`. Array bounds are inclusive; item errors include their array index. `UNIQUE` compares normalized VV values and structural keys. Use `ALLOWDUPS` when duplicate items are permitted.

For rules that need I/O or other cross-validation, use `CandidateValue` and `vv.candidate()` instead of constructing the final domain value during syntax validation. A candidate keeps its locally validated primitive private. `crossValidate()` or `crossValidateAsync()` receives that primitive for the check; only a successful check calls the candidate's finalizer and returns the full value. A candidate has no `exposeUnchecked()` method.

```ts
class AccountNameCandidate extends CandidateValue<string, AccountName> {
  private constructor(name: string) {
    super(name, (validatedName: string): AccountName => new AccountName(validatedName));
  }

  static tryParse(input: string): ValidationResult<AccountNameCandidate, string> {
    if (!/^[a-z][a-z0-9]{2,20}$/u.test(input)) {
      return ValidationResult.failure(input, ["Account name syntax is invalid."]);
    }
    return ValidationResult.success(new AccountNameCandidate(input));
  }
}

const accountNameCandidate = vv.candidate(AccountNameCandidate);
const syntaxValidated = accountNameCandidate.parse("alice");
const availableName = await syntaxValidated.crossValidateAsync(async (name: string) =>
  await accountNameExists(name) ? { message: "The account name is already taken." } : null
);
```

`vv.recordMap` validates object keys and values and returns a `JsonMap`. The map retains validated keys in memory and serializes to a safe JSON object.

Raw Zod schemas cannot be passed into VV composition functions. Create or adapt a VV value class or schema before using it in a VV object, array, or map.

## Disclosure

Validated values use the disclosure policy selected by their value class when converted to strings or JSON. `CodingIdentifier` uses public disclosure because identifiers are not inherently sensitive. Value classes that hold sensitive data can use `RedactedDisclosure`. `vv.JSONEXPOSED` opts a field into raw JSON serialization; it does not change the value's ordinary string disclosure. Choose redacted disclosure only for values that are actually sensitive.
