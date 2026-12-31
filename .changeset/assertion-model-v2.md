---
"@checkstack/common": minor
"@checkstack/backend-api": major
"@checkstack/healthcheck-common": major
"@checkstack/healthcheck-backend": major
"@checkstack/healthcheck-execution": minor
"@checkstack/satellite-common": minor
"@checkstack/satellite": minor
"@checkstack/ai-common": minor
---

Assertion model v2. Rules can be grouped as All of, Any of or None of (one level). Each rule or group has a severity (Unhealthy or Degraded), rules can be optional, and every rule has a stable id. Rules on a list can explicitly match every, any, none or one indexed item, and the failing item is reported. Each rule declares an expected type. The engine fixes these semantic defects:
- messages use field labels and units instead of internal names;
- a missing field fails, or is skipped when the rule is optional;
- `exists` and `isNull` are distinct;
- numbers are never silently coerced;
- an invalid or unsafe regex is rejected when the check is saved, and matching is bounded in size;
- the actual value is shown with its type;
- a rule error is a third state.

The run verdict is the worst failing severity, or a transport failure with its stage. A degraded run counts toward the degraded threshold only. Each collector declares a result contract with `defineCollectorResult` (assertable fields, default rules, viewer). Stored rule lists migrate to the v2 shape, and failing runs plus the last healthy run keep a capture of the raw response.

BREAKING CHANGES:
- `@checkstack/backend-api` no longer exports `evaluateAssertion`, `evaluateAssertions`, `evaluateJsonPathAssertions` or the field factories `numericField`, `timeThresholdField`, `stringField`, `booleanField`, `enumField`, `jsonPathField`, `arrayField`, nor the operator enums `NumericOperators`, `StringOperators`, `BooleanOperators`, `ArrayOperators` and `DynamicOperators`. Use `evaluateAssertionSet`, `validateAssertionSet` and `operatorsForKind` from `@checkstack/common`.
- `CollectorStrategy` requires `resultContract`. Declare it with `defineCollectorResult({ schema, assertable, defaults })` from the same schema as `result`.
- `@checkstack/healthcheck-common` replaces `CollectorAssertionSchema` / `CollectorAssertion` with `CollectorAssertionsSchema` (an assertion set: rules and groups). `CollectorDto` has a required `result` contract DTO.
- A rule on a missing field now fails unless it is `optional`, including negative rules (`notEquals`, `notContains`, `notIncludes`) that used to pass.
- The AI capability schema returns `assertable` (fields with their operators) and `defaultRules` instead of `assertionOperators`.
- Stored run outcomes JSON-quote string actual values (`"ok"`) so text and numbers stay distinguishable.
