/**
 * Assertion model v2 for backends.
 *
 * The model, the engine and save-time validation are pure and live in
 * `@checkstack/common` (`assertions/*`) so the frontend, the AI dry run and
 * GitOps use the exact same rules. This module re-exports the backend-facing
 * surface under its historical import path and adds the transport-stage
 * classification the run executors use to tell a transport failure's stage.
 */
export {
  AssertionGroupSchema,
  AssertionItemSchema,
  AssertionRuleSchema,
  AssertionSetInputSchema,
  AssertionSetSchema,
  GroupMemberRuleSchema,
  GroupModeSchema,
  OPERATOR_LABELS,
  OPERATOR_PHRASES,
  RULE_OPERATORS,
  RuleExpectedTypeSchema,
  RuleMatchModeSchema,
  RuleOperatorSchema,
  RuleSeveritySchema,
  checkRulePattern,
  evaluateAssertionSet,
  evaluateRule,
  flattenAssertionSet,
  isAssertionGroup,
  normalizeAssertionSet,
  readAssertionSet,
  validateAssertionSet,
  worseVerdict,
  type AssertionGroup,
  type AssertionItem,
  type AssertionRule,
  type AssertionSet,
  type AssertionSetEvaluation,
  type AssertionVerdict,
  type GroupMemberRule,
  type RuleOperator,
  type RuleOutcome,
  type RuleSeverity,
} from "@checkstack/common";
