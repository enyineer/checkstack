import React from "react";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import { ScopedResourcePicker } from "@checkstack/auth-frontend";
import {
  healthCheckScheduleForm,
  type AssignmentDefaults,
  type NotificationPolicy,
  AssignmentSettingsSectionSlot,
  type RegisterEditorPart,
  type StateThresholds,
} from "@checkstack/healthcheck-common";
import { ExtensionSlot } from "@checkstack/frontend-api";
import { DynamicForm, Panel, Subheading, cn, type JsonSchema } from "@checkstack/ui";
import { describeRunCost } from "../editor/editor-draft.logic";
import { KeptMounted } from "./KeptMounted";
import { EnvironmentsEditor, LocationsEditor, type SatelliteOption } from "./SettingEditors";
import { SystemOverridesSheet } from "./SystemOverridesSheet";
import { SystemsTable } from "./SystemsTable";
import {
  costSystems,
  type AssignmentRow,
  type SystemRowView,
} from "./staged-systems.logic";

export interface WhereItRunsSectionProps {
  rows: ReadonlyArray<SystemRowView>;
  /** A system whose settings sheet opens (a deep link); later changes open it too. */
  initialOpenSystemId?: string;
  defaults: AssignmentDefaults;
  onDefaultsChange: (next: AssignmentDefaults) => void;
  intervalSeconds: number;
  onIntervalChange: (seconds: number) => void;
  onIntervalValidChange: (valid: boolean) => void;
  showInlineErrors: boolean;
  environments: ReadonlyArray<{ id: string; name: string; systemIds: ReadonlyArray<string> }>;
  satellites: ReadonlyArray<SatelliteOption>;
  /** Set when the Checkstack server cannot run this check type (a Browser check without a browser). */
  localUnavailableReason?: string;
  /**
   * The check is push-driven (a job calls Checkstack): nothing probes it, so
   * there are no locations (satellites) to pick and no check interval.
   */
  push?: boolean;
  /** The thresholds of the check type while none are set; omitted, the platform's. */
  strategyThresholds?: StateThresholds | undefined;
  platformNotificationPolicy: NotificationPolicy | undefined;
  /** The check's own settings cannot change (no access or GitOps). */
  checkReadOnly: boolean;
  /** Whether the caller may add systems at all. */
  canAddSystems: boolean;
  /** A new check without a system: the picker stands out, it is the next step. */
  highlightPicker?: boolean;
  readOnlyReason: (systemId: string) => string | undefined;
  configurationId: string | undefined;
  registerPart: RegisterEditorPart;
  onAdd: (system: { id: string; name: string }) => void;
  /** Resolve a picked system's name. */
  systemName: (id: string) => string;
  onRowChange: (row: AssignmentRow) => void;
  onRemove: (systemId: string) => void;
}

const scheduleSchema = healthCheckScheduleForm.toJsonSchema() as JsonSchema;

/** Why a push check has no location picker. */
const PUSH_LOCATIONS_NOTE =
  "A push check is called by your job, so there is nothing for a satellite to probe. It cannot be assigned to satellites.";

/**
 * "Where it runs": the systems the check runs on (each with its own
 * settings sheet), the settings every system uses unless it overrides them,
 * and how often it runs, with what that costs.
 */
export function WhereItRunsSection({
  rows,
  initialOpenSystemId,
  defaults,
  onDefaultsChange,
  intervalSeconds,
  onIntervalChange,
  onIntervalValidChange,
  showInlineErrors,
  environments,
  satellites,
  localUnavailableReason,
  push = false,
  strategyThresholds,
  platformNotificationPolicy,
  checkReadOnly,
  canAddSystems,
  highlightPicker = false,
  readOnlyReason,
  configurationId,
  registerPart,
  onAdd,
  systemName,
  onRowChange,
  onRemove,
}: WhereItRunsSectionProps): React.ReactElement {
  const [openSystemId, setOpenSystemId] = React.useState<string | undefined>(initialOpenSystemId);
  // Systems whose sheet was opened: their plugin sections stay mounted (and
  // their unsaved parts registered) after "Done", until the page's Save.
  const [openedIds, setOpenedIds] = React.useState<ReadonlyArray<string>>(
    initialOpenSystemId ? [initialOpenSystemId] : [],
  );
  const [pluginSectionsTarget, setPluginSectionsTarget] = React.useState<HTMLDivElement | null>(null);
  const openSystem = React.useCallback((systemId: string) => {
    setOpenSystemId(systemId);
    setOpenedIds((current) => (current.includes(systemId) ? current : [...current, systemId]));
  }, []);
  const requestedOpen = React.useRef(initialOpenSystemId);
  React.useEffect(() => {
    if (!initialOpenSystemId || requestedOpen.current === initialOpenSystemId) return;
    requestedOpen.current = initialOpenSystemId;
    openSystem(initialOpenSystemId);
  }, [initialOpenSystemId, openSystem]);
  const systemEnvironmentIds = React.useCallback(
    (systemId: string) =>
      environments.filter((environment) => environment.systemIds.includes(systemId)).map((environment) => environment.id),
    [environments],
  );
  const environmentName = React.useCallback(
    (id: string) => environments.find((environment) => environment.id === id)?.name ?? "Unknown environment",
    [environments],
  );
  const satelliteName = React.useCallback(
    (id: string) => satellites.find((satellite) => satellite.id === id)?.name ?? "Unknown satellite",
    [satellites],
  );
  const openView = rows.find((view) => view.row.systemId === openSystemId);
  const cost = describeRunCost({
    intervalSeconds,
    systems: costSystems({ rows: rows.map((view) => view.row), systemEnvironmentIds }),
  });

  return (
    <>
      <div id="hc-systems" className="scroll-mt-20 space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <Subheading>Systems</Subheading>
            <p className="text-xs text-muted-foreground">The check runs on every system listed here.</p>
          </div>
          {canAddSystems && (
            <Panel
              padding={highlightPicker ? "md" : "none"}
              className={cn("w-full max-w-xs", highlightPicker ? "border-primary ring-1 ring-primary" : "border-transparent")}
              {...(highlightPicker ? { "data-testid": "hc-first-system" } : {})}
            >
              {highlightPicker && <p className="mb-2 text-sm font-medium">Choose a system to start this check.</p>}
              <ScopedResourcePicker
                resourceType={catalogResourceTypes.system}
                action="manage"
                noun="system"
                placeholder="Add a system"
                ariaLabel="Add a system to this check"
                value={null}
                excludeIds={rows.map((view) => view.row.systemId)}
                onValueChange={(id) => {
                  if (id) onAdd({ id, name: systemName(id) });
                }}
              />
            </Panel>
          )}
        </div>
        <SystemsTable
          rows={rows}
          environmentName={environmentName}
          systemEnvironmentIds={systemEnvironmentIds}
          satelliteName={satelliteName}
          readOnlyReason={readOnlyReason}
          onOpen={openSystem}
          onChange={onRowChange}
          onRemove={onRemove}
        />
      </div>

      <Panel surface="inset" padding="lg" className="space-y-4">
        <div>
          <Subheading>For all systems</Subheading>
          <p className="text-xs text-muted-foreground">
            Every system uses these unless its own settings override them.
          </p>
        </div>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="space-y-2">
            <Subheading headingLevel={4}>Locations</Subheading>
            {push ? (
              <p className="text-sm text-muted-foreground">{PUSH_LOCATIONS_NOTE}</p>
            ) : (
              <LocationsEditor
                idPrefix="hc-defaults-locations"
                includeLocal={defaults.includeLocal ?? true}
                satelliteIds={defaults.satelliteIds ?? []}
                satellites={satellites}
                {...(localUnavailableReason ? { localUnavailableReason } : {})}
                disabled={checkReadOnly}
                onChange={({ includeLocal, satelliteIds }) => onDefaultsChange({ ...defaults, includeLocal, satelliteIds })}
              />
            )}
          </div>
          <div className="space-y-2">
            <Subheading headingLevel={4}>Environments</Subheading>
            <EnvironmentsEditor
              idPrefix="hc-defaults-environments"
              value={defaults.environmentIds ?? null}
              environments={environments}
              disabled={checkReadOnly}
              onChange={(environmentIds) => onDefaultsChange({ ...defaults, environmentIds })}
            />
          </div>
        </div>
      </Panel>

      {push ? (
        <p className="text-xs text-muted-foreground">
          This check is not run on a timer: your job calls Checkstack. The expected schedule is set under the
          check type above.
        </p>
      ) : (
        <div className="space-y-1">
          <fieldset disabled={checkReadOnly} className="min-w-0 max-w-xl">
            <DynamicForm
              schema={scheduleSchema}
              value={{ intervalSeconds }}
              idPrefix="hc-schedule"
              revealAllErrors={showInlineErrors}
              // The interval is always set: there is nothing to fill.
              onDefaultsFilled={() => {}}
              onValidChange={onIntervalValidChange}
              onValueChange={(next) => {
                const seconds = next.intervalSeconds;
                onIntervalChange(typeof seconds === "number" ? Math.round(seconds) : 0);
              }}
            />
          </fieldset>
          <p className="text-xs text-muted-foreground">{cost}</p>
        </div>
      )}

      <SystemOverridesSheet
        row={openView?.raw}
        defaults={defaults}
        intervalSeconds={intervalSeconds}
        satellites={satellites}
        {...(localUnavailableReason ? { localUnavailableReason } : {})}
        push={push}
        environments={openView ? environments.filter((environment) => environment.systemIds.includes(openView.row.systemId)) : []}
        strategyThresholds={strategyThresholds}
        platformNotificationPolicy={platformNotificationPolicy}
        readOnlyReason={openView ? readOnlyReason(openView.row.systemId) : undefined}
        configurationId={configurationId}
        pluginSectionsRef={setPluginSectionsTarget}
        onChange={onRowChange}
        onClose={() => setOpenSystemId(undefined)}
      />
      {configurationId && (
        <KeptMounted
          keys={openedIds.filter((id) => rows.some((view) => view.row.systemId === id))}
          activeKey={openSystemId}
          target={pluginSectionsTarget}
          render={(systemId) => (
            <SystemPluginSections
              configurationId={configurationId}
              systemId={systemId}
              readOnly={readOnlyReason(systemId) !== undefined}
              registerPart={registerPart}
            />
          )}
        />
      )}
    </>
  );
}

/** One system's `AssignmentSettingsSectionSlot` fillers (stable context). */
function SystemPluginSections({
  configurationId,
  systemId,
  readOnly,
  registerPart,
}: {
  configurationId: string;
  systemId: string;
  readOnly: boolean;
  registerPart: RegisterEditorPart;
}): React.ReactElement {
  // Tag every part this system's sections register, so its row shows Unsaved.
  const registerSystemPart = React.useCallback<RegisterEditorPart>(
    (part) => registerPart({ ...part, systemId }),
    [registerPart, systemId],
  );
  const context = React.useMemo(
    () => ({ configurationId, systemId, readOnly, registerPart: registerSystemPart }),
    [configurationId, systemId, readOnly, registerSystemPart],
  );
  return <ExtensionSlot slot={AssignmentSettingsSectionSlot} context={context} />;
}
