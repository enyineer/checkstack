import { countLabel, type IconName } from "@checkstack/common";
import type {
  BackendConfigDto,
  SecretsBackendInfo,
} from "@checkstack/secrets-common";
import type {
  ConnectionTestResult,
  ConnectorTypeOption,
  EditorIssue,
  JsonSchema,
} from "@checkstack/ui";

/** Prefix of the setup page's sections and anchors. */
export const BACKEND_SETUP_PREFIX = "sb";
/** Prefix of the config field DOM ids (`<prefix>-<key>`). */
export const BACKEND_FIELD_PREFIX = "sb-field";
/** Id of the section that explains a switch and asks for confirmation. */
export const BACKEND_SWITCH_SECTION = "switch";
/** DOM id of the switch confirmation checkbox, so the save bar can jump to it. */
export const BACKEND_SWITCH_ANCHOR = "sb-switch-confirm";

/** A backend with nothing to configure still renders an (empty) form. */
export const EMPTY_BACKEND_SCHEMA = { type: "object", properties: {} } as JsonSchema;

/** The registered info of a backend id, if registered. */
export function findBackend({
  config,
  backendId,
}: {
  config: BackendConfigDto | undefined;
  backendId: string;
}): SecretsBackendInfo | undefined {
  return config?.backends.find((entry) => entry.id === backendId);
}

/** The icon of a backend: a disk for the built-in store, a cloud for an external one. */
export function backendIcon({ backend }: { backend: SecretsBackendInfo | undefined }): IconName {
  return backend?.configSchema === undefined ? "HardDrive" : "Cloud";
}

/** What a backend's description says, completed with how its values are managed. */
function backendDescription({ backend }: { backend: SecretsBackendInfo }): string {
  const managed = backend.writable
    ? "Values are added and rotated here."
    : "Values are managed in the external store; only names are listed here.";
  return backend.description ? `${backend.description} ${managed}` : managed;
}

/** The cards of the Type picker: every backend, the active one badged "Active". */
export function backendTypeOptions({
  config,
}: {
  config: BackendConfigDto;
}): ConnectorTypeOption[] {
  return config.backends.map((backend) => ({
    id: backend.id,
    label: backend.label,
    description: backendDescription({ backend }),
    icon: backendIcon({ backend }),
    ...(backend.id === config.activeBackend ? { badge: "Active" } : {}),
  }));
}

/** The editable seed of one backend: its stored values and stored secret fields. */
export function backendEditorSeed({
  config,
  backendId,
}: {
  config: BackendConfigDto | undefined;
  backendId: string;
}): {
  backend: SecretsBackendInfo | undefined;
  values: Record<string, unknown>;
  keptSecrets: string[];
} {
  const stored = config?.configs?.[backendId];
  return {
    backend: findBackend({ config, backendId }),
    values: stored ? { ...stored.values } : {},
    keptSecrets: stored ? [...stored.storedSecretFields] : [],
  };
}

/**
 * Whether saving sends the form: a configurable backend that is new, or whose
 * form was edited. Switching to an already-configured backend without touching
 * its form sends no config (the stored one stays).
 */
export function shouldSendConfig({
  backend,
  dirty,
}: {
  backend: SecretsBackendInfo | undefined;
  dirty: boolean;
}): boolean {
  if (!backend?.configSchema) return false;
  return dirty || !backend.configured;
}

/** Key-order-independent equality of two JSON-like values. */
export function sameValues({ a, b }: { a: unknown; b: unknown }): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  for (const key of keys) {
    // A key set to undefined is the same as an absent key.
    if (!sameValues({ a: left[key], b: right[key] })) return false;
  }
  return true;
}

/** Whether the page has anything to save: another backend, or an edited form. */
export function backendSetupDirty({
  activeBackend,
  typeId,
  initial,
  value,
}: {
  activeBackend: string;
  typeId: string;
  initial: Record<string, unknown>;
  value: Record<string, unknown>;
}): boolean {
  return typeId !== activeBackend || !sameValues({ a: initial, b: value });
}

/** What switching to another backend does, in the words the Switch section shows. */
export interface SwitchPlan {
  /** False when the chosen backend is the active one. */
  switching: boolean;
  fromLabel: string;
  toLabel: string;
  /** Plain-language paragraphs, in order. */
  paragraphs: string[];
  /** Label of the confirmation checkbox. */
  confirmLabel: string;
}

/**
 * Explain a switch from what the backend actually does: Checkstack reads and
 * writes only the active backend, `${{ secrets.NAME }}` references resolve
 * there, and existing secrets are neither copied nor deleted.
 */
export function switchPlan({
  config,
  targetId,
  secretCount,
}: {
  config: BackendConfigDto;
  targetId: string;
  /** How many secrets the active backend holds, when known. */
  secretCount?: number;
}): SwitchPlan {
  const from = findBackend({ config, backendId: config.activeBackend });
  const to = findBackend({ config, backendId: targetId });
  const fromLabel = from?.label ?? config.activeBackend;
  const toLabel = to?.label ?? targetId;
  const switching = targetId !== config.activeBackend;
  if (!switching) {
    return { switching, fromLabel, toLabel, paragraphs: [], confirmLabel: "" };
  }
  const held =
    secretCount === undefined
      ? "Secrets stay"
      : `Your ${countLabel({ count: secretCount, singular: "secret" })} ${secretCount === 1 ? "stays" : "stay"}`;
  const paragraphs = [
    `Secrets are not copied between backends. ${held} in ${fromLabel}, untouched, but Checkstack stops reading them: every \${{ secrets.NAME }} reference now resolves in ${toLabel}.`,
    to?.writable === false
      ? `${toLabel} is read-through. A reference only resolves when a secret with that name already exists in ${toLabel}. Values are managed there, and Checkstack lists only their names.`
      : `A reference fails until a secret with that name exists in ${toLabel}. Add the secrets you still need after you switch.`,
    `Switching back to ${fromLabel} makes its secrets available again.`,
  ];
  return {
    switching,
    fromLabel,
    toLabel,
    paragraphs,
    confirmLabel: `I understand that references resolve in ${toLabel} after the switch`,
  };
}

/** The blocker while a switch is not confirmed (none when not switching). */
export function switchIssues({
  plan,
  confirmed,
}: {
  plan: SwitchPlan;
  confirmed: boolean;
}): EditorIssue[] {
  if (!plan.switching || confirmed) return [];
  return [
    {
      section: BACKEND_SWITCH_SECTION,
      anchor: BACKEND_SWITCH_ANCHOR,
      message: "Confirm the switch",
    },
  ];
}

/** Map `testBackend`'s answer (plus the measured time) to the Test panel's result. */
export function backendTestResult({
  result,
  durationMs,
}: {
  result: { ok: boolean; message: string };
  durationMs?: number;
}): ConnectionTestResult {
  return {
    ok: result.ok,
    message: result.message,
    ...(durationMs === undefined ? {} : { durationMs }),
  };
}

/**
 * The save bar's words. An untested draft says "Not tested yet", a passed
 * test says so, a failed test is a warning (the admin may be fixing a broken
 * backend, so it never blocks the save).
 */
export function backendSaveBar({
  plan,
  activeLabel,
  tested,
}: {
  plan: SwitchPlan;
  activeLabel: string;
  tested: ConnectionTestResult | undefined;
}): { summary: string[]; warning?: string } {
  const what = plan.switching
    ? `Switches the active backend from ${plan.fromLabel} to ${plan.toLabel}.`
    : `Saves the settings of ${activeLabel}.`;
  if (tested && !tested.ok) {
    return {
      summary: [what],
      warning: `The last test failed: ${tested.message} You can still save, for example to fix a broken backend.`,
    };
  }
  return { summary: [`${what} ${tested ? "The test passed." : "Not tested yet."}`] };
}

/** The strip's link into the setup page: edit a configurable backend, else change it. */
export function storageStripAction({
  config,
}: {
  config: BackendConfigDto | undefined;
}): string {
  const active = findBackend({ config, backendId: config?.activeBackend ?? "" });
  return active?.configSchema === undefined ? "Change backend" : "Edit settings";
}
