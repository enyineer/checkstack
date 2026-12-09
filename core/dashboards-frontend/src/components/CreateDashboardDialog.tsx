import React, { useId, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { FileJson, LayoutTemplate } from "lucide-react";
import { accessApiRef, useApi, usePluginClient } from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import { SelectField } from "./option-fields";
import {
  catalogAccess,
  catalogResourceTypes,
  type System,
} from "@checkstack/catalog-common";
import {
  DashboardVisibilitySchema,
  DashboardsApi,
  type Panel,
  dashboardsAccess,
  dashboardsRoutes,
  type DashboardVisibility,
} from "@checkstack/dashboards-common";
import {
  TeamOwnershipPicker,
  teamCreateErrorMessage,
  useManageableResources,
} from "@checkstack/auth-frontend";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FormError,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
  cn,
  toastError,
  toastSuccess,
  useToast,
} from "@checkstack/ui";
import { useDataSources } from "../hooks/registries";
import { DASHBOARD_TEMPLATES, instantiateTemplate } from "../lib/templates";
import { parseDashboardImport } from "../lib/import";

type Source = { kind: "template"; templateId: string } | { kind: "import" };


/** Select value of the "no system" choice (a global dashboard). */
const GLOBAL_DASHBOARD = "__global__";

interface CreateDashboardDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Systems to offer (filtered to those the caller may manage). */
  systems: System[];
  /** Pre-select (and lock) the system, e.g. from a system page. */
  fixedSystemId?: string;
  /**
   * Create the dashboard WITH these panels instead of a template / import
   * (e.g. "Save to dashboard" on the ad-hoc query page). Hides "Start from".
   */
  seedPanels?: Panel[];
  /** Pre-select (not lock) the system. */
  initialSystemId?: string;
}

export const CreateDashboardDialog: React.FC<CreateDashboardDialogProps> = ({
  open,
  onOpenChange,
  systems,
  fixedSystemId,
  seedPanels,
  initialSystemId,
}) => {
  const client = usePluginClient(DashboardsApi);
  const accessApi = useApi(accessApiRef);
  const toast = useToast();
  const navigate = useNavigate();
  const ids = useId();
  const dataSources = useDataSources();

  const { allowed: allowGlobal } = accessApi.useAccess(dashboardsAccess.dashboard.manage);
  const { manageable } = useManageableResources({
    items: systems,
    getId: (s) => s.id,
    accessRule: catalogAccess.system.manage,
    objectType: catalogResourceTypes.system,
    allowAllOverride: allowGlobal,
    keepIds: fixedSystemId ? [fixedSystemId] : undefined,
  });

  const [systemId, setSystemId] = useState(
    fixedSystemId ?? initialSystemId ?? "",
  );
  const isGlobal = systemId === GLOBAL_DASHBOARD;
  const [visibility, setVisibility] = useState<DashboardVisibility>("authenticated");
  const [title, setTitle] = useState("");
  const [teamId, setTeamId] = useState<string | null>(null);
  const [teamError, setTeamError] = useState<string | null>(null);
  const [source, setSource] = useState<Source>({ kind: "template", templateId: "overview" });
  const [importText, setImportText] = useState("");

  const importResult = useMemo(
    () => (source.kind === "import" && importText.trim() ? parseDashboardImport(importText) : null),
    [source.kind, importText],
  );
  const effectiveTitle = title.trim() || (importResult?.ok ? importResult.value.title : "");

  const reset = () => {
    setSystemId(fixedSystemId ?? initialSystemId ?? "");
    setVisibility("authenticated");
    setTitle("");
    setTeamId(null);
    setTeamError(null);
    setSource({ kind: "template", templateId: "overview" });
    setImportText("");
  };

  const createMutation = client.createDashboard.useMutation({
    onSuccess: (dashboard) => {
      toastSuccess(toast, `Created "${dashboard.title}"`);
      onOpenChange(false);
      reset();
      navigate(
        `${resolveRoute(dashboardsRoutes.routes.view, { dashboardId: dashboard.id })}?edit=1`,
      );
    },
    onError: (error) => {
      const inline = teamCreateErrorMessage(error);
      if (inline) {
        setTeamError(inline);
        return;
      }
      toastError(toast, "Failed to create dashboard", error);
    },
  });

  const canSubmit =
    systemId !== "" &&
    effectiveTitle !== "" &&
    (seedPanels !== undefined ||
      source.kind === "template" ||
      importResult?.ok === true) &&
    !createMutation.isPending;

  const submit = () => {
    if (!canSubmit) return;
    const installed = new Set(dataSources.keys());
    if (seedPanels) {
      createMutation.mutate({
        systemId: isGlobal ? undefined : systemId,
        visibility,
        title: effectiveTitle,
        panels: seedPanels,
        teamId: teamId ?? undefined,
      });
      return;
    }
    if (source.kind === "import" && importResult?.ok) {
      const doc = importResult.value;
      createMutation.mutate({
        systemId: isGlobal ? undefined : systemId,
        visibility,
        title: effectiveTitle,
        description: doc.description,
        tags: doc.tags,
        panels: doc.panels,
        settings: doc.settings,
        teamId: teamId ?? undefined,
      });
      return;
    }
    const template =
      source.kind === "template"
        ? DASHBOARD_TEMPLATES.find((t) => t.id === source.templateId)
        : undefined;
    createMutation.mutate({
      systemId: isGlobal ? undefined : systemId,
      visibility,
      title: effectiveTitle,
      panels: template ? instantiateTemplate({ template, installedDataSourceIds: installed }) : [],
      teamId: teamId ?? undefined,
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent size="lg">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className="space-y-5"
        >
          <DialogHeader>
            <DialogTitle>New dashboard</DialogTitle>
            <DialogDescription>
              Build it for one system, or as a global dashboard whose panels each pick a system.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor={`${ids}-system`}>System</Label>
              <Select
                value={systemId}
                onValueChange={(next) => {
                  setSystemId(next);
                  // System templates need a system; a global one starts blank.
                  if (next === GLOBAL_DASHBOARD) setSource({ kind: "template", templateId: "blank" });
                }}
                disabled={!!fixedSystemId}
              >
                <SelectTrigger id={`${ids}-system`}>
                  <SelectValue placeholder="Choose a system" />
                </SelectTrigger>
                <SelectContent>
                  {allowGlobal && !fixedSystemId && (
                    <SelectItem value={GLOBAL_DASHBOARD}>No system (global dashboard)</SelectItem>
                  )}
                  {manageable.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {manageable.length === 0 && !allowGlobal && (
                <FormError className="text-xs">
                  You don&apos;t manage any system yet, so you can&apos;t add a dashboard.
                </FormError>
              )}
            </div>
            <div className="grid gap-2">
              <Label htmlFor={`${ids}-title`}>Title</Label>
              <Input
                id={`${ids}-title`}
                value={title}
                maxLength={200}
                placeholder={importResult?.ok ? importResult.value.title : "e.g. API overview"}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
          </div>

          <TeamOwnershipPicker
            value={teamId}
            onChange={(id) => {
              setTeamId(id);
              setTeamError(null);
            }}
            // A dashboard for a system follows the creator's team role on that
            // system, so naming an owning team is optional then.
            allowGlobal={allowGlobal || (!!systemId && !isGlobal)}
            error={teamError}
            parentResourceType={catalogResourceTypes.system}
            parentResourceIds={systemId && !isGlobal ? [systemId] : []}
          />

          <SelectField
            label="Who can view"
            value={visibility}
            options={[
              { id: "team", label: "Only its teams" },
              { id: "authenticated", label: "Everyone signed in" },
              { id: "public", label: "Public (anyone with the link)" },
            ]}
            onChange={(next) => setVisibility(DashboardVisibilitySchema.parse(next))}
          />

          {!seedPanels && (
          <div className="grid gap-2">
            <Label>Start from</Label>
            <div className="grid gap-2 sm:grid-cols-3">
              {DASHBOARD_TEMPLATES.map((template) => {
                const active = source.kind === "template" && source.templateId === template.id;
                return (
                  <button
                    key={template.id}
                    type="button"
                    onClick={() => setSource({ kind: "template", templateId: template.id })}
                    className={cn(
                      "rounded-lg border bg-card p-3 text-left",
                      active ? "border-primary ring-1 ring-primary" : "border-border hover:border-primary/50",
                    )}
                  >
                    <span className="flex items-center gap-2 text-sm font-medium">
                      <LayoutTemplate className="h-4 w-4 text-muted-foreground" />
                      {template.label}
                    </span>
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {template.description}
                    </span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setSource({ kind: "import" })}
                className={cn(
                  "rounded-lg border bg-card p-3 text-left",
                  source.kind === "import"
                    ? "border-primary ring-1 ring-primary"
                    : "border-border hover:border-primary/50",
                )}
              >
                <span className="flex items-center gap-2 text-sm font-medium">
                  <FileJson className="h-4 w-4 text-muted-foreground" />
                  Import JSON
                </span>
                <span className="mt-1 block text-xs text-muted-foreground">
                  Paste a dashboard exported from another system.
                </span>
              </button>
            </div>
          </div>

          )}

          {!seedPanels && source.kind === "import" && (
            <div className="grid gap-2">
              <Textarea
                rows={8}
                className="font-mono text-xs"
                placeholder='{ "schemaVersion": 1, "title": "...", "panels": [...] }'
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
              />
              {importResult && !importResult.ok && (
                <FormError className="text-xs">{importResult.error}</FormError>
              )}
              {importResult?.ok && (
                <p className="text-xs text-muted-foreground">
                  {importResult.value.panels.length} panels ready to import.
                </p>
              )}
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!canSubmit}>
              {createMutation.isPending ? "Creating…" : "Create dashboard"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
