# `@untrust/vv`

`@untrust/vv` defines named domain values that cross an explicit runtime validation and normalization boundary. It implements Standard Schema and can be consumed by any compatible Node.js framework adapter.

```ts
import {
  classifications, defineTypes, disclosures, noAdditionalValidation,
  object, regexString
} from "@untrust/vv";

export const mytypes = defineTypes({
  Username: {
    archetype: regexString({
      normalize: value => value.trim().toLowerCase(),
      bounds: { minimum: 3, maximum: 40 },
      pattern: /^[a-z][a-z0-9-]*$/,
      validateAdditional: noAdditionalValidation
    }),
    classification: classifications.public(),
    disclosure: disclosures.public<string>()
  }
});

const username = mytypes.Username(" Alice ");
username.exposeUnchecked(); // "alice"
```

Definitions must choose both a classification and a disclosure policy. Built-in
archetypes own their security-critical sequence: raw bounds, parsing, trait
normalization, archetype validation, domain bounds, then additional validation.
Additional validation can reject a value but cannot bypass earlier checks.

`singleLine` and `multiline` require bounds and explicit tab, Unicode
`OtherSymbol`, and path-safety decisions. They reject malformed UTF-16 and
Unicode categories outside the library allowlist, normalize to NFC, and check
bounds again. `boundedValue` requires both serialized-input length bounds and
parsed-value bounds for numbers, dates, and other ordered domains.
`regexString` is full-match and bounded, but native JavaScript has no reliable
regex timeout; patterns must be structurally safe or use a timeout-capable engine.

For resource-dependent rules, `ValueType.prepare()` returns a distinct
`CrossValidationCandidate`, not the final named value. Its `crossValidate` and
`crossValidateAsync` receivers are the only typed path to the finalized value,
so a locally valid username cannot accidentally be used before uniqueness,
authorization, or existence checks complete.

Use it at the request boundary:

```ts
const CreateUser = object({ username: mytypes.Username });
app.post("/users", { body: CreateUser }, (req, res) => {
  req.body.username; // nominal Username value
});
```

Use `array` for bounded collections of VV values or nested VV schemas:

```ts
const Batch = object({
  usernames: array(mytypes.Username, { minimum: 1, maximum: 100 })
});
```

Import `array` alongside `object`. Bounds are inclusive, mandatory, and fixed
when the schema is created. VV rejects non-arrays or out-of-range lengths
before item validation, validates each item, and reports errors with indexed
paths. The output is a frozen, readonly array of validated items. Array item
schemas must themselves be VV-minted. Apply a separate request-byte limit too.

Custom archetypes and disclosures are explicit unchecked escape hatches:

```ts
const even = defineUncheckedCustomArchetype({
  kind: "company.even",
  details: { primitive: "number" },
  validate(input) { /* return a ValidationResult<number> */ }
});

const lastFour = defineUncheckedCustomDisclosure({
  kind: "company.last-four",
  toPublicValue: value => `****${value.slice(-4)}`,
  toPublicString: value => `****${value.slice(-4)}`
});
```

The library prevents ordinary checked TypeScript from constructing or interchanging named values, but TypeScript assertions and `any` can bypass static types. Unchecked custom factories must be security-reviewed because the core cannot enforce their validation or disclosure behavior.

## Zod 4 domain schemas

The additive Zod API is available from `@untrust/vv/zod`. It uses concrete,
immutable validated objects and makes disclosure a property of the value (and,
for JSON only, an explicit schema decision). Zod is its runtime validation
engine; public schemas are VV-owned `VvSchema<Output, Input>` values. Use
`Infer<typeof schema>` and `Input<typeof schema>` for their TypeScript output
and input types.

```ts
import { CodingIdentifier, UNIQUE, vv } from "@untrust/vv/zod";

const vv_CodingIdentifier = vv.val(CodingIdentifier);
const vv_Example = vv.object({
  internalName: vv_CodingIdentifier,
  publishedName: vv.JSONEXPOSED(vv_CodingIdentifier),
  tags: vv.array(vv_CodingIdentifier, { min: 1, max: 20 }, UNIQUE)
});

const value = vv_Example.parse({
  internalName: "CustomerName",
  publishedName: "CustomerName",
  tags: ["CustomerName"]
});
```

VV schemas expose parsing and the relaxation operations `optional()`,
`nullable()`, and `default()`. They do not expose Zod's constraint-adding
methods (`refine()`, `check()`, and similar), object configuration methods, or
raw Zod schema composition. Configure constraints in VV constructors such as
`object`, `array`, and `recordMap`; compose schemas created by `vv` or pass VV
value factories.

`JSON.stringify(value)` produces `{"internalName":"****","publishedName":"CustomerName","tags":["****"]}`.

Prefer passing and storing the VV validated objects themselves. Do **not** copy
them into a simplified raw structure by calling `exposeUnchecked()` for every
member: retaining VV objects preserves the disclosure policy in logs and JSON
serialization. `exposeUnchecked()` is an intentional escape hatch for a
third-party or backward-compatibility boundary; new application code should
continue to use the validated object directly.

`vv.JSONEXPOSED(...)` is the conspicuous, schema-local exception for a field
whose raw value may be serialized to JSON. It does not change `toString()` or
allow implicit primitive conversion. `vv.recordMap(...)` validates and keeps
its object keys as validated values, and `UNIQUE` compares VV values by their
validated content (including nested structural keys), not object identity.
"# vv_ts" 
