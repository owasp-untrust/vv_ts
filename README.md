# `@untrust/vv`

VV provides validated domain values and composable request schemas through `@untrust/vv/zod`. Zod 4 performs runtime parsing. VV adds domain value constructors, schema composition, disclosure behavior, and TypeScript inference.

The sections below describe the VV schema contracts. The runtime implements compatible object recognition, named invariants, augmentation, projection, and parsed-output protection described below.

## Value preservation

A parsed VV output is a collection of VV value objects, not a collection of unwrapped primitives. Each value object carries both its validation result and its disclosure behavior. Keep those objects intact throughout application code so logging, serialization, equality, and other operations continue to respect the value's policy.

Access the underlying primitive only through `exposeUnchecked()`, and only at a deliberate compatibility boundary where a third-party or built-in API requires it. Do not store the extracted primitive, return it as the domain value, or use it to replace the VV object. For output that must be serialized to JSON, use the dedicated `JsonExposed` mechanism and document that decision.

## Import and build

```ts
import { CodingIdentifier, MultilineUnicode, MultilineUnicodeWithTabs, SingleLineUnicode } from "@untrust/vv/prebuilt";
import { ALLOWDUPS, UNIQUE, vv, type InputT, type VVInfer } from "@untrust/vv/zod";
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
type CreateCustomerInput = InputT<typeof CreateCustomer>;

const input: CreateCustomerInput = {
  name: "CustomerName",
  tags: ["new"],
};
const customer: CreateCustomerOutput = CreateCustomer.parse(input);
```

Schemas expose `parse`, `safeParse`, `optional()`, `nullable()`, and `default()`. Parsing returns VV value objects for domain fields, preserving their disclosure behavior. Array bounds are inclusive; item errors include their array index. `UNIQUE` compares normalized VV values and structural keys. Use `ALLOWDUPS` when duplicate items are permitted.

Prefer to avoid `vv.refine()`. When you control an interface's shape, design it so valid cases can be described directly with object schemas, unions, and domain value classes instead of adding a refinement rule. Use `vv.refine()` when the interface shape is fixed or the relationship between its validated fields cannot be expressed through schema composition.

## Recognizing parsed objects

Each `vv.object()` schema has an `is()` predicate. It recognizes immutable outputs produced by VV when their recorded validation evidence satisfies the schema's output requirements. Separately created compatible schemas can recognize the same output. Named invariant requirements use the exact invariant token, and array/map constraints and child contracts must match.

```ts
const Field = vv.object({ kind: vv.enum(["field"]), name: CodingIdentifier });
const Method = vv.object({ kind: vv.enum(["method"]), name: CodingIdentifier });
const Member = vv.union([Field, Method]);

const member = Member.parse({ kind: "field", name: "CustomerName" });
if (Field.is(member)) {
  member.kind; // "field"
}
```

Recognition follows unions, arrays, maps, nested objects, refinements, optional/nullable/default schemas, and path-augmented schemas. Object and augmented schemas expose `is()`. Equivalent augmented schemas recognize each other's outputs when their base and metadata field requirements are compatible; base-only outputs do not satisfy an augmented schema. `is()` does not parse, normalize, rerun predicates or selectors, or expose domain values. A plain object, ordinary copy, or JSON round trip has no trusted evidence; parsing it again through VV can establish evidence. Recognition checks trusted evidence and safe own data properties of frozen outputs, so it does not run getters or proxy traps. Outputs are immutable, which keeps the recorded evidence valid.

An object output from a union can be recognized by more than one compatible alternative. TypeScript predicates narrow both true and false branches, so use false-branch narrowing only for closed unions whose output types are distinguishable and whose runtime requirements match those distinctions. Overlapping structural types cannot always be separated reliably. Evidence is private to one library instance and process; it does not survive serialization or ordinary copying. Do not use `is()` alone for authorization decisions.

Recognition compares the declared output requirements, including exact array and map bounds, duplicate policy, selector identity, child schema contracts, and required named invariant tokens. It does not infer a constraint from the current contents of a container. For example, an empty array still carries the element contract declared by the schema that parsed it.

## Named invariants and proof types

Use `vv.invariant()` for a reusable rule that should be represented in the inferred output type. Give each rule a stable, independently declared `const` symbol. The token identifies the predicate; registering the same token with a different predicate throws. A widened `symbol` or a union of tokens cannot create a tracked invariant.

```ts
const AccountBase = vv.object({
  mode: vv.enum(["normal", "alias"]),
  alias: vv.optional(CodingIdentifier),
});
const ACCOUNT_RULE = Symbol("account-rule");
const accountRule = vv.invariant(
  ACCOUNT_RULE,
  (account: VVInfer<typeof AccountBase>) => account.mode !== "alias" || account.alias !== undefined,
  "Aliases require an alias name."
);

const Account = vv.refine(AccountBase, accountRule);
type AccountOutput = VVInfer<typeof Account>;
type AccountInput = InputT<typeof Account>;
```

Named refinements validate parsed VV values. Their output types carry the invariant identity, and applying another named refinement accumulates its proof. Two different tokens remain different proofs even when their predicates or descriptions match. Raw input types do not require proofs. The legacy anonymous `vv.refine(schema, predicate, message)` overload still validates at runtime, but it does not create a named proof.

Predicates should be pure and deterministic, and depend only on their parsed input. VV gives predicates a detached view that ignores writes to the parsed structure; TypeScript casts and external side effects remain outside the type guarantee.

## Array and map constraints

Array and record-map bounds are inclusive and are part of the inferred output type. Separate schemas with the same literal bounds and policy are compatible. Different bounds or duplicate policies are incompatible. A plain array or unconstrained `JsonMap` cannot claim to have passed those checks.

`UNIQUE` compares normalized VV values and structural values. For uniqueness by a selected key, provide a named selector with `vv.invariantKey()` as the fourth array argument. Reuse its token only with the same selector function. Named selectors have distinct type identities; anonymous selector functions remain supported for runtime checks but do not give the output a named selector proof.

```ts
const MEMBER_KEY = Symbol("member-key");
const Member = vv.object({ name: CodingIdentifier, category: vv.enum(["field", "method"]) });
const selectMemberName = (member: VVInfer<typeof Member>) => member.name;
const memberKey = vv.invariantKey(MEMBER_KEY, selectMemberName);

const Members = vv.array(Member, { min: 0, max: 100 }, UNIQUE, memberKey);
const MemberIndex = vv.recordMap(CodingIdentifier, Member, { min: 1, max: 100 });
```

Parsed objects and arrays are detached from caller-owned input and protected from mutation. Parsed `JsonMap` values reject `set()` and `delete()`; tuples returned by iterators are copies and cannot change the map. Supported VV value instances retain their class and disclosure behavior. Unsupported mutable class outputs fail closed.

## Augmenting schemas

`vv.augment()` adds validated metadata fields to object nodes selected by field paths. A relative path starts at each reachable object; a path beginning with `.` starts at the root. The exact path `"."` selects the root object. Arrays, maps, unions, and optional/nullable wrappers do not add path segments.

```ts
const Domain = vv.object({ member: vv.object({ name: CodingIdentifier }) });
const StoredDomain = vv.augment(Domain, {
  targets: [".member"],
  fields: { origin: vv.enum(["scan", "ai", "user"]) },
});

const snapshot = StoredDomain.parse({ member: { name: "CustomerName", origin: "scan" } });
const stored: VVInfer<typeof StoredDomain> = snapshot;
```

Use `"."` when the metadata belongs to the root object itself:

```ts
const StoredDomain = vv.augment(Domain, {
  targets: ["."],
  fields: { nonCryptoGuid: vv.val(Uuid).optional() },
});
```

Targets may be traversed through nested objects, arrays, maps, unions, optional and nullable wrappers, and recursive lazy schemas. Multiple rules can add different fields in one call. Unknown or duplicate targets, field collisions, unsupported roots, and defaults enclosing a target are rejected. Defaults outside targeted subtrees and defaults in metadata retain their normal behavior. Metadata schemas are validated but are not recursively augmented.

### Additional example: augmenting class details

The following works, but it is a poor pattern: the relative paths can match deeper nodes with the same field names, and identical augmentation fields are repeated across several rules.

```ts
const vv_StoredClassSnapshot = vv.augment(vv_ClassDetails, [
  { targets: ["methods"], fields: { origin: vv_Origin, changedAt: vv_IsoDateTimeOrUnknown } },
  { targets: ["methods.overloads"], fields: { origin: vv_Origin, changedAt: vv_IsoDateTimeOrUnknown } },
  { targets: ["relations"], fields: { origin: vv_Origin, changedAt: vv_IsoDateTimeOrUnknown } },
]);
```

Prefer absolute paths when possible, and combine augmentations that add the same fields into as few rules as possible:

```ts
const vv_StoredClassSnapshot = vv.augment(vv_ClassDetails, {
  targets: [".methods", ".methods.overloads", ".relations"],
  fields: { origin: vv_Origin, changedAt: vv_IsoDateTimeOrUnknown },
});
```

The original schema remains usable. Augmentation first validates the original representation, including its refinements, duplicate checks, and union order, then validates metadata for the selected branch. Metadata does not satisfy a failing original rule. A metadata failure does not cause the parser to switch to a later union branch.

## Projecting to the original domain

An augmented schema exposes `projectOriginal()`. It accepts only a value successfully parsed by that exact augmented schema instance and returns the original inferred domain type, including its named invariant and built-in constraint proofs.

```ts
const Domain = vv.object({ member: vv.object({ name: CodingIdentifier }) });
const Stored = vv.augment(Domain, {
  targets: [".member"],
  fields: { origin: vv.enum(["scan", "ai", "user"]) },
});

const snapshot = Stored.parse({ member: { name: "CustomerName", origin: "scan" } });
const domain: VVInfer<typeof Domain> = Stored.projectOriginal(snapshot);
```

Projection removes metadata at targeted nodes and does not parse, normalize, or expose values again. Repeated projection is allowed. Raw objects, spreads, JSON round trips, and values from a different augmented schema instance are not projectable until parsed by the intended schema. Nested validated values keep their identity where possible.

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
