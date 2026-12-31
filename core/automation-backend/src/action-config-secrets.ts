/**
 * Secret handling for automation ACTION config (`secret()` fields of a
 * provider action's config schema).
 *
 * Action config rides the platform's ONE config-secret extraction channel
 * ({@link ConfigSecretChannel} in `@checkstack/secrets-backend`, shared with
 * health-check and integration connection configs). This module only binds the
 * channel to an automation action scope; extract / inflate / merge / prune /
 * delete are the shared implementations.
 *
 * A `secret()` field of an action config holds exactly one of:
 * - an INLINE value typed by the operator. On save it moves into an internal
 *   secret (local backend, AES-GCM) and the stored definition keeps only an
 *   opaque MARKER `__autosecret__:<scopeToken>:<secretId>`;
 * - a `${{ secrets.NAME }}` REFERENCE, kept verbatim and resolved through the
 *   active backend right before the action runs;
 * - a legacy bare literal (rows written before this channel shipped), passed
 *   through at run time until the boot backfill extracts it.
 *
 * Why a per-action scope TOKEN (instead of a path or the optional action id):
 * automation actions are an editable TREE. Steps are re-ordered, nested,
 * duplicated and copied between branches, and most have no `id`. Keying the
 * internal secret by position would make a re-ordered step resolve ANOTHER
 * step's secret. The token is a random UUID minted the first time a step's
 * secret is extracted and travels WITH the step inside its markers, so a moved
 * step keeps its own secret. The internal-secret key is
 * `["automation", automationId, token, secretId]`: binding the automation id
 * means a marker copied from another automation can never resolve there, and
 * keying by the schema's `secretId` at the leaf (never the marker's embedded
 * id) means a marker copied into a different field never resolves it.
 *
 * Reads return the marker (an opaque handle, never a value) so the editor, an
 * AI agent or an API client can round-trip an untouched secret losslessly.
 * A blank or absent secret on update also keeps the stored value (the
 * platform's `mergeConfigSecrets` convention) and the clear sentinel drops it.
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { mergeConfigSecrets, type SecretsService } from "@checkstack/backend-api";
import {
  AUTOMATION_SECRET_MARKER_PREFIX,
  isSecretClearSentinel,
} from "@checkstack/common";
import {
  extractScopeSecrets,
  inflateScopeSecrets,
  pruneScopeSecrets,
  deleteScopeSecrets,
  walkSecretFields,
  MissingSecretIdError,
  type ConfigSecretChannel,
  type InternalSecretsService,
} from "@checkstack/secrets-backend";
import { isSecretReference } from "@checkstack/secrets-common";
import type { AutomationDefinition } from "@checkstack/automation-common";

// RELEASED marker prefix, shared with the form widgets (`isStoredSecretMarker`).
export { AUTOMATION_SECRET_MARKER_PREFIX } from "@checkstack/common";

/** Resolve a provider action's config schema by its qualified id. */
export type GetActionSchema = (actionId: string) => z.ZodTypeAny | undefined;

/** Thrown when a step's stored secret cannot be carried over on save. */
export class ActionSecretError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ActionSecretError";
  }
}

// ============================================================================
// Channel binding
// ============================================================================

function secretParts({
  automationId,
  token,
  secretId,
}: {
  automationId: string;
  token: string;
  secretId: string;
}): string[] {
  return ["automation", automationId, token, secretId];
}

/** The extraction channel bound to ONE step (scope token) of one automation. */
function actionChannel({
  automationId,
  token,
}: {
  automationId: string;
  token: string;
}): ConfigSecretChannel {
  return {
    markerPrefix: `${AUTOMATION_SECRET_MARKER_PREFIX}${token}:`,
    keyParts: (secretId) => secretParts({ automationId, token, secretId }),
  };
}

/**
 * Schema-free channel over a WHOLE definition, used only to scan markers for
 * delete / orphan prune. The embedded marker id is `<token>:<secretId>`, so the
 * parts it yields are exactly the parts {@link actionChannel} writes.
 */
function definitionChannel(automationId: string): ConfigSecretChannel {
  return {
    markerPrefix: AUTOMATION_SECRET_MARKER_PREFIX,
    keyParts: (embedded) => {
      const parsed = parseEmbeddedId(embedded);
      return parsed
        ? secretParts({ automationId, ...parsed })
        : ["automation", automationId, embedded];
    },
  };
}

function parseEmbeddedId(
  embedded: string,
): { token: string; secretId: string } | undefined {
  const separator = embedded.indexOf(":");
  if (separator <= 0 || separator === embedded.length - 1) return undefined;
  return {
    token: embedded.slice(0, separator),
    secretId: embedded.slice(separator + 1),
  };
}

/** Parse an automation secret marker, or undefined for any other value. */
export function parseAutomationSecretMarker(
  value: string,
): { token: string; secretId: string } | undefined {
  if (!value.startsWith(AUTOMATION_SECRET_MARKER_PREFIX)) return undefined;
  return parseEmbeddedId(value.slice(AUTOMATION_SECRET_MARKER_PREFIX.length));
}

// ============================================================================
// Definition walk
// ============================================================================

export interface ProviderActionNode {
  action: string;
  id?: string;
  config: Record<string, unknown>;
}

/** A provider action located in a definition's action tree. */
export interface LocatedProviderAction {
  /** Structural path, e.g. `actions[1].choose[0].sequence[2]`. */
  path: string;
  /** The action object itself (mutating it mutates the walked tree). */
  node: ProviderActionNode;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Every provider action in an action tree, including those nested in
 * `choose` branches, `else`, `parallel`, `repeat` and `sequence`.
 */
export function collectProviderActions(
  actions: unknown,
): LocatedProviderAction[] {
  const out: LocatedProviderAction[] = [];

  const visitList = (list: unknown, path: string): void => {
    if (!Array.isArray(list)) return;
    for (const [index, item] of list.entries()) visit(item, `${path}[${index}]`);
  };

  const visit = (node: unknown, path: string): void => {
    if (!isPlainObject(node)) return;
    if (typeof node.action === "string") {
      if (isPlainObject(node.config)) {
        out.push({ path, node: node as unknown as ProviderActionNode });
      }
      return;
    }
    if (Array.isArray(node.choose)) {
      for (const [index, branch] of node.choose.entries()) {
        if (isPlainObject(branch)) {
          visitList(branch.sequence, `${path}.choose[${index}].sequence`);
        }
      }
    }
    visitList(node.else, `${path}.else`);
    visitList(node.parallel, `${path}.parallel`);
    if (isPlainObject(node.repeat)) {
      visitList(node.repeat.sequence, `${path}.repeat.sequence`);
    }
    visitList(node.sequence, `${path}.sequence`);
  };

  visitList(actions, "actions");
  return out;
}

interface SecretLeaf {
  path: string;
  secretId: string | undefined;
  value: string;
}

async function secretLeaves({
  schema,
  config,
}: {
  schema: z.ZodTypeAny;
  config: Record<string, unknown>;
}): Promise<SecretLeaf[]> {
  const leaves: SecretLeaf[] = [];
  await walkSecretFields({
    value: config,
    schema,
    visit: async (leaf) => {
      leaves.push(leaf);
      return leaf.value;
    },
  });
  return leaves;
}

function markerTokens(leaves: SecretLeaf[]): string[] {
  const tokens: string[] = [];
  for (const leaf of leaves) {
    const marker = parseAutomationSecretMarker(leaf.value);
    if (marker && !tokens.includes(marker.token)) tokens.push(marker.token);
  }
  return tokens;
}

/**
 * Pair an incoming step with its stored counterpart: a step with an `id` pairs
 * with the stored step of the same id; one without pairs with the stored step
 * at the same position when that is the same action and also has no id.
 */
export function createStepPairing(
  stored: AutomationDefinition | undefined,
): (located: LocatedProviderAction) => ProviderActionNode | undefined {
  const storedById = new Map<string, ProviderActionNode>();
  const storedByPath = new Map<string, ProviderActionNode>();
  for (const { path, node } of stored
    ? collectProviderActions(stored.actions)
    : []) {
    if (node.id) storedById.set(node.id, node);
    storedByPath.set(path, node);
  }
  return ({ path, node }) => {
    const candidate = node.id ? storedById.get(node.id) : storedByPath.get(path);
    if (!candidate || candidate.action !== node.action) return;
    if (!node.id && candidate.id) return;
    return candidate;
  };
}

// ============================================================================
// WRITE path: merge + extract (create / update / GitOps / backfill)
// ============================================================================

/**
 * Prepare a definition for storage: restore kept secrets from the stored
 * definition, then move every inline `secret()` value of every provider action
 * into the internal secret store, leaving a marker. References pass through.
 * Returns a NEW definition (the input is not mutated) plus the count of values
 * moved. Steps whose action is not registered are left as-is (no schema).
 *
 * Pairing for "keep the stored secret" (a blank or absent field): a step with
 * an `id` pairs with the stored step of the same id; a step without one pairs
 * with the stored step at the same position when that step is the same action
 * and also has no id.
 */
export async function prepareDefinitionSecrets({
  automationId,
  definition,
  stored,
  getActionSchema,
  internalSecrets,
}: {
  automationId: string;
  definition: AutomationDefinition;
  stored: AutomationDefinition | undefined;
  getActionSchema: GetActionSchema;
  internalSecrets: InternalSecretsService;
}): Promise<{ definition: AutomationDefinition; extracted: number }> {
  const next = structuredClone(definition);
  const partnerOf = createStepPairing(stored);

  // Pass 1: merge kept secrets and collect each step's own marker tokens, so a
  // stored token is only reused by a step when no incoming step carries it.
  const steps: {
    located: LocatedProviderAction;
    schema: z.ZodTypeAny;
    config: Record<string, unknown>;
    leaves: SecretLeaf[];
    partner: ProviderActionNode | undefined;
  }[] = [];
  const incomingTokens = new Set<string>();
  for (const located of collectProviderActions(next.actions)) {
    const schema = getActionSchema(located.node.action);
    if (!schema) continue;
    const partner = partnerOf(located);
    const config = mergeConfigSecrets({
      schema,
      incoming: located.node.config,
      stored: partner?.config,
    });
    const leaves = await secretLeaves({ schema, config });
    if (leaves.length === 0) {
      located.node.config = config;
      continue;
    }
    for (const token of markerTokens(leaves)) incomingTokens.add(token);
    steps.push({ located, schema, config, leaves, partner });
  }

  // Pass 2: pick one scope token per step, carry over secrets stored under a
  // different token (a duplicated / copied step), then extract inline values.
  const claimed = new Set<string>();
  let extracted = 0;
  for (const { located, schema, config, leaves, partner } of steps) {
    const own = markerTokens(leaves).find((token) => !claimed.has(token));
    let token = own;
    if (!token && partner) {
      const partnerLeaves = await secretLeaves({ schema, config: partner.config });
      token = markerTokens(partnerLeaves).find(
        (candidate) => !claimed.has(candidate) && !incomingTokens.has(candidate),
      );
    }
    token ??= randomUUID();
    claimed.add(token);

    const localized = (await walkSecretFields({
      value: config,
      schema,
      visit: async ({ path, secretId, value }) => {
        const marker = parseAutomationSecretMarker(value);
        if (!marker) return value;
        if (secretId === undefined) throw new MissingSecretIdError(path);
        // Read by THIS leaf's schema id (never the marker's embedded id), and
        // only within this automation: a marker pasted from another field or
        // another automation can never resolve a secret it does not own.
        const carried = await internalSecrets.get({
          parts: secretParts({ automationId, token: marker.token, secretId }),
        });
        const isOwn =
          marker.token === token &&
          value === `${AUTOMATION_SECRET_MARKER_PREFIX}${token}:${secretId}`;
        if (carried !== undefined && isOwn) return value;
        if (carried === undefined) {
          throw new ActionSecretError(
            `The stored secret in "${located.path}.config.${path}" (${located.node.action}) belongs to another automation or no longer exists. Enter the value again or use a \${{ secrets.NAME }} reference.`,
          );
        }
        return carried;
      },
    })) as Record<string, unknown>;

    const result = await extractScopeSecrets({
      channel: actionChannel({ automationId, token }),
      schema,
      config: localized,
      internalSecrets,
    });
    located.node.config = result.config;
    extracted += result.extracted;
  }

  return { definition: next, extracted };
}

/**
 * Delete internal secrets ORPHANED by a write: a marker present in the previous
 * definition whose coordinates are gone from the next one (a step removed, a
 * secret re-entered or cleared, a value swapped for a reference). Schema-free.
 */
export async function pruneDefinitionSecrets({
  automationId,
  previous,
  next,
  internalSecrets,
}: {
  automationId: string;
  previous: AutomationDefinition | undefined;
  next: AutomationDefinition;
  internalSecrets: InternalSecretsService;
}): Promise<number> {
  if (!previous) return 0;
  return pruneScopeSecrets({
    channel: definitionChannel(automationId),
    oldConfig: { actions: previous.actions },
    newConfig: { actions: next.actions },
    internalSecrets,
  });
}

/**
 * Delete every internal secret an automation's definition points at. Schema-
 * free, so it also cleans up steps whose action plugin is uninstalled.
 */
export async function deleteDefinitionSecrets({
  automationId,
  definition,
  internalSecrets,
}: {
  automationId: string;
  definition: AutomationDefinition;
  internalSecrets: InternalSecretsService;
}): Promise<void> {
  await deleteScopeSecrets({
    channel: definitionChannel(automationId),
    config: { actions: definition.actions },
    internalSecrets,
  });
}

// ============================================================================
// READ path: redaction
// ============================================================================

/**
 * Redact ONE action config for display: markers and `${{ secrets.NAME }}`
 * references stay (a handle and a pointer, never a value); any other non-empty
 * value (a legacy literal, or one the operator just typed) is replaced by
 * `replacement`.
 */
export async function redactActionConfigSecrets({
  schema,
  config,
  replacement,
}: {
  schema: z.ZodTypeAny;
  config: Record<string, unknown>;
  replacement: string;
}): Promise<Record<string, unknown>> {
  return (await walkSecretFields({
    value: config,
    schema,
    visit: async ({ value }) => {
      if (value.length === 0) return value;
      if (isSecretReference(value)) return value;
      if (parseAutomationSecretMarker(value)) return value;
      return replacement;
    },
  })) as Record<string, unknown>;
}

/**
 * PURE (async walk): paths of secret fields holding a LITERAL value - not
 * blank, not a `${{ secrets.NAME }}` reference, not a stored-secret marker,
 * not the clear sentinel. GitOps reports these so the author moves the value
 * out of the repository into a secret reference.
 */
export async function findLiteralDefinitionSecrets({
  definition,
  getActionSchema,
}: {
  definition: AutomationDefinition;
  getActionSchema: GetActionSchema;
}): Promise<string[]> {
  const paths: string[] = [];
  for (const { path, node } of collectProviderActions(definition.actions)) {
    const schema = getActionSchema(node.action);
    if (!schema) continue;
    for (const leaf of await secretLeaves({ schema, config: node.config })) {
      const value = leaf.value.trim();
      if (value.length === 0) continue;
      if (isSecretReference(value)) continue;
      if (parseAutomationSecretMarker(value)) continue;
      if (isSecretClearSentinel(value)) continue;
      paths.push(`${path}.config.${leaf.path}`);
    }
  }
  return paths;
}

/**
 * Redact a definition for a read path (API, AI tools). A legacy literal not yet
 * moved by the backfill becomes `""`; on the next save a blank secret means
 * "keep the stored value", so a round-trip never loses it.
 */
export async function redactDefinitionSecrets({
  definition,
  getActionSchema,
}: {
  definition: AutomationDefinition;
  getActionSchema: GetActionSchema;
}): Promise<AutomationDefinition> {
  const located = collectProviderActions(definition.actions);
  if (located.length === 0) return definition;
  const next = structuredClone(definition);
  for (const { node } of collectProviderActions(next.actions)) {
    const schema = getActionSchema(node.action);
    if (!schema) continue;
    node.config = await redactActionConfigSecrets({
      schema,
      config: node.config,
      replacement: "",
    });
  }
  return next;
}

// ============================================================================
// RUN path: inflate
// ============================================================================

/**
 * Resolve every `secret()` field of ONE rendered + validated action config to
 * its real value, right before `execute` / `dryRun`: a marker from the internal
 * store, a `${{ secrets.NAME }}` reference through the active backend, a legacy
 * literal passes through. Returns the inflated config plus every resolved value
 * (the caller adds them to the run's mask set). Fail-closed: a reference that
 * cannot resolve or a marker whose secret is gone throws, so the step fails
 * instead of sending the marker or reference text.
 *
 * The secrets service is only fetched when a field actually holds a value.
 */
export async function inflateActionConfigSecrets({
  automationId,
  schema,
  config,
  getSecrets,
}: {
  automationId: string;
  schema: z.ZodTypeAny;
  config: Record<string, unknown>;
  getSecrets: () => Promise<Pick<SecretsService, "internal" | "resolver">>;
}): Promise<{ config: Record<string, unknown>; values: string[] }> {
  const leaves = await secretLeaves({ schema, config });
  if (!leaves.some((leaf) => leaf.value.length > 0)) {
    return { config, values: [] };
  }

  for (const leaf of leaves) {
    if (
      leaf.value.startsWith(AUTOMATION_SECRET_MARKER_PREFIX) &&
      !parseAutomationSecretMarker(leaf.value)
    ) {
      throw new ActionSecretError(
        `The stored secret in "${leaf.path}" is malformed. Enter the value again.`,
      );
    }
  }
  const tokens = markerTokens(leaves);
  if (tokens.length > 1) {
    throw new ActionSecretError(
      "This step's stored secrets belong to different steps. Save the automation again to repair it.",
    );
  }

  const secrets = await getSecrets();
  return inflateScopeSecrets({
    channel: actionChannel({ automationId, token: tokens[0] ?? randomUUID() }),
    schema,
    config,
    internalSecrets: secrets.internal,
    secretResolver: secrets.resolver,
  });
}

/**
 * Best-effort: resolve every action-config secret a definition declares and
 * return the values, for re-seeding a resuming pod's run mask set. A step whose
 * secret no longer resolves is skipped (its own re-run fails clearly).
 */
export async function collectDefinitionSecretValues({
  automationId,
  definition,
  getActionSchema,
  getSecrets,
}: {
  automationId: string;
  definition: AutomationDefinition;
  getActionSchema: GetActionSchema;
  getSecrets: () => Promise<Pick<SecretsService, "internal" | "resolver">>;
}): Promise<string[]> {
  const values: string[] = [];
  for (const { node } of collectProviderActions(definition.actions)) {
    const schema = getActionSchema(node.action);
    if (!schema) continue;
    try {
      const inflated = await inflateActionConfigSecrets({
        automationId,
        schema,
        config: node.config,
        getSecrets,
      });
      values.push(...inflated.values);
    } catch {
      // Skipped on purpose: see the doc comment.
    }
  }
  return values;
}
