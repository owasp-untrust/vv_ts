# `@untrust/vv`

VV provides validated domain values and composable request schemas through `@untrust/vv/zod`. Zod 4 performs runtime parsing. VV adds domain value constructors, schema composition, disclosure behavior, and TypeScript inference.

## Value preservation

A parsed VV output is a collection of VV value objects, not a collection of unwrapped primitives. Each value object carries both its validation result and its disclosure behavior. Keep those objects intact throughout application code so logging, serialization, equality, and other operations continue to respect the value's policy.

Access the underlying primitive only through `exposeUnchecked()`, and only at a deliberate compatibility boundary where a third-party or built-in API requires it. Do not store the extracted primitive, return it as the domain value, or use it to replace the VV object. For output that must be serialized to JSON, use the dedicated `JsonExposed` mechanism and document that decision.

`vv.guard()` and `vv.expose()` are deprecated. `vv.guard()` creates a schema whose output is a plain value without VV disclosure behavior; `vv.expose()` removes a VV wrapper from schema output. Define a VV value class for custom validation and compose it with `vv.val()` instead. Compose existing VV schemas with `vv.object`, `vv.array`, and `vv.union` while preserving their wrapped output values.

## Import and build

```ts
import { CodingIdentifier, MultilineUnicode, MultilineUnicodeWithTabs, SingleLineUnicode } from "@untrust/vv/prebuilt";
import { UNIQUE, vv, type VVInfer, type Input } from "@untrust/vv/zod";
```

Built-in value classes are available from `@untrust/vv/prebuilt`; schema and validation APIs are available from `@untrust/vv/zod`.

Build and verify the package from this repository with:

```sh
npm run build
npm test
```

## Domain values

A VV value class validates and normalizes its input, then returns an immutable named value. Extend `ValidatedString` or `ValidatedNumber` for a domain-specific value, or use a built-in value such as `CodingIdentifier`.

```ts
const parsedIdentifier = CodingIdentifier.tryParse("CustomerName");
if (parsedIdentifier.isOk()) {
  const identifier = parsedIdentifier.value;
  identifier.toPublicString();
}
```

Use `exposeUnchecked()` only when code intentionally needs the underlying primitive. String conversion and JSON serialization use the value's disclosure policy.

Concrete VV value classes must have semantically meaningful domain names, such as `HumanName` or `ReleaseNotes`. Reusable abstract bases may instead use technical specification names that describe their validation, such as `SingleLineUnicode`, `MultilineUnicode`, or `PrintableAscii`. A technical validation rule should be the base of a domain-named VV value, not its concrete domain type name.

The built-in Unicode bases reject malformed UTF-16 and disallowed control characters. `SingleLineUnicode` rejects line breaks and tabs. `MultilineUnicode` canonicalizes CRLF and CR line endings to LF, allows LF, and rejects tabs; `MultilineUnicodeWithTabs` allows tabs as well. Extend these bases with domain-named value classes and supply the disclosure policy and length bounds.

## Request schemas

Create schemas with `vv.object`, `vv.array`, and `vv.recordMap`. Use VV value classes or schemas as fields and array items.

```ts
const CreateCustomer = vv.object({
  name: CodingIdentifier,
  tags: vv.array(CodingIdentifier, { min: 1, max: 20 }, UNIQUE),
});

type CreateCustomerOutput = VVInfer<typeof CreateCustomer>;
type CreateCustomerInput = Input<typeof CreateCustomer>;

const input: CreateCustomerInput = {
  name: "CustomerName",
  tags: ["new"],
};
const customer: CreateCustomerOutput = CreateCustomer.parse(input);
```

Schemas expose `parse`, `safeParse`, `optional()`, `nullable()`, and `default()`. Parsing returns VV value objects for domain fields, preserving their disclosure behavior. Array bounds are inclusive; item errors include their array index. `UNIQUE` compares normalized VV values and structural keys. Use `ALLOWDUPS` when duplicate items are permitted.

Prefer to avoid `vv.refine()`. When you control an interface's shape, design it so valid cases can be described directly with object schemas, unions, and domain value classes instead of adding a refinement rule. Use `vv.refine()` when the interface shape is fixed or the relationship between its validated fields cannot be expressed through schema composition.

For rules that need I/O or other cross-validation, use `CandidateValue` and `vv.candidate()` instead of constructing the final domain value during syntax validation. A candidate keeps its locally validated primitive private. `crossValidate()` or `crossValidateAsync()` receives that primitive for the check; only a successful check calls the candidate's finalizer and returns the full value. A candidate has no `exposeUnchecked()` method.

```ts
import { err, ok, type Result } from "neverthrow";
import { CandidateValue, ValidationError } from "@untrust/vv/zod";

class AccountNameCandidate extends CandidateValue<string, AccountName> {
  private constructor(name: string) {
    super(name, (validatedName: string): AccountName => new AccountName(validatedName));
  }

  static tryParse(input: string): Result<AccountNameCandidate, ValidationError> {
    if (!/^[a-z][a-z0-9]{2,20}$/u.test(input)) {
      return err(new ValidationError(input, "Account name syntax is invalid."));
    }
    return ok(new AccountNameCandidate(input));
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

Validated values use the disclosure policy selected by their value class when converted to strings or JSON. `CodingIdentifier` uses public disclosure because identifiers are not inherently sensitive. Value classes that hold sensitive data can use `RedactedDisclosure`. `vv.JSONEXPOSED` opts a field into raw JSON serialization as a deliberate JSON compatibility boundary; it does not change the value's ordinary string disclosure. Choose redacted disclosure only for values that are actually sensitive.
