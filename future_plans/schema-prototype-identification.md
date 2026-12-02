# Plan: Identify VV schemas through their prototypes

## Goal

Replace the module-local `WeakSet` used by `isVvSchema()` with a marker inherited from a shared schema prototype. This removes the registry entry for each schema and allows independently loaded copies of VV to recognize each other's schemas.

The check is intended to prevent accidental use of a non-VV schema. It is not intended to establish security or prevent a caller from deliberately imitating a VV schema.

## Design

Provide two shared prototypes in each loaded copy of VV:

- An object schema prototype for schemas returned by `object()` and `array()`.
- A function schema prototype for callable schemas created by `defineTypes()`.

Each prototype has an `isVvSchema: true` property. Schema instances inherit this property; they do not each receive their own marker property. Each loaded copy of VV has its own pair of prototypes and therefore its own two marker properties. A global prototype registry is unnecessary: `isVvSchema()` reads the inherited marker, so it can recognize schemas created by another copy of VV.

The function schema prototype must inherit from `Function.prototype` so callable schemas retain normal function behavior, including `call`, `apply`, and `bind`. Set a schema's prototype before freezing it. Object and array schemas must continue to expose their existing Standard Schema behavior.

Keep `isVvSchema()` as the public check. It should reject `null` and values other than objects and functions, and recognize the inherited marker on schemas. Remove the `WeakSet` and its registration calls when all core schema constructors use the new prototypes.

The inherited property is a convention: an unrelated object can carry the same property, deliberately or accidentally. Choose and document the property name with that tradeoff in mind. No claim of authenticity or tamper resistance is made.

## Duplicate-load startup warning

When the core VV module initializes and creates its prototypes, check for a previous VV initialization in the same JavaScript realm. Store only diagnostic metadata in `globalThis` under a `Symbol.for(...)` key; do not share prototypes or register individual schemas. The metadata records the package version and enough state to avoid repeating the same warning for every subsequent load. It must not keep schema instances alive.

Warn through `console.warn` when another copy initializes. The warning must identify `@untrust/vv` and report the previously observed and newly loaded versions. If both versions are the same, describe the condition as multiple copies of that version; if they differ, identify the different versions. Further newly observed versions should also be reported without producing a warning for each schema creation. The version must come from package or build metadata and remain accurate for published and bundled builds; define and test how it is supplied during the build rather than maintaining an unrelated hardcoded value.

Initialization and schema validation must continue after the warning. This diagnostic detects copies that execute in the same realm; separate processes, workers, or isolated realms do not necessarily share `globalThis` and cannot be reliably detected by this mechanism. A bundle that merges copies into one initialization also provides no second initialization to detect.

## Zod compatibility

The separate VV Zod API creates Zod schemas with their own prototypes. This plan does not change those prototypes or automatically make Zod schemas pass the core `isVvSchema()` check. If direct acceptance of Zod schemas is required, define that policy separately while preserving Zod behavior.

## Acceptance checks

- `isVvSchema()` recognizes callable value types, object schemas, and array schemas, including schemas created by a second independently loaded copy of VV in the same JavaScript realm.
- The marker is inherited from the appropriate prototype and is not an own property on each schema.
- Ordinary unrelated objects, functions, and primitives without the marker are rejected.
- Callable schemas still validate and support normal function methods. Object and array validation and existing freeze behavior continue to work.
- Existing consumers, including array item validation and Mandate's VV schema policy, can use schemas from either loaded copy.
- The module-local schema `WeakSet` and per-schema registration are removed.
- Independently initializing a second copy in the same realm warns once for the repeated version; loading a distinct version reports both versions. One initialization and repeated schema creation produce no duplicate-load warning.
- The warning does not stop either copy from creating or validating schemas, and its diagnostic metadata does not retain schemas.

Prototype storage and engine behavior can affect actual memory usage. Measure representative workloads if a quantitative memory saving is needed.
