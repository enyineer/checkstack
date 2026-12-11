import { REFRESH_INTERVALS } from "@checkstack/common";
import React, { useId, useState } from "react";
import { Copy, Download, Trash2 } from "lucide-react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Textarea,
  useToast,
  toastSuccess,
} from "@checkstack/ui";
import { toDashboardExport, type Dashboard, type DashboardSettings, type DashboardVisibility } from "@checkstack/dashboards-common";
import { SelectField } from "./option-fields";
import { SharingSection } from "./SharingSection";
import { panelDataSourceIds } from "../lib/public-access";
import {
  parseTimeRangeKey,
  timeRangeKey,
  timeRangeOptions,
} from "../lib/time-range-options";

export interface DashboardMeta {
  title: string;
  description: string | null;
  tags: string[];
  settings: DashboardSettings;
  visibility: DashboardVisibility;
  visibleRoleIds: string[];
}

interface DashboardSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The current (draft) dashboard. */
  dashboard: Dashboard;
  onApply: (meta: DashboardMeta) => void;
  /** Present only when the caller may delete the dashboard. */
  onDelete?: () => void;
}

/** Parse a comma-separated tag input into unique, trimmed tags. */
export function parseTags(text: string): string[] {
  return [...new Set(text.split(",").map((t) => t.trim()).filter(Boolean))].slice(0, 20);
}

function slugify(title: string): string {
  return title.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-").replaceAll(/^-|-$/g, "") || "dashboard";
}

const SettingsForm: React.FC<Omit<DashboardSettingsDialogProps, "open">> = ({
  onOpenChange,
  dashboard,
  onApply,
  onDelete,
}) => {
  const ids = useId();
  const toast = useToast();
  const [title, setTitle] = useState(dashboard.title);
  const [description, setDescription] = useState(dashboard.description ?? "");
  const [tags, setTags] = useState(dashboard.tags.join(", "));
  const [rangeKey, setRangeKey] = useState(
    timeRangeKey({ range: dashboard.settings.timeRange }),
  );
  const [refresh, setRefresh] = useState(String(dashboard.settings.refreshSeconds));
  const [sharing, setSharing] = useState({
    visibility: dashboard.visibility,
    visibleRoleIds: dashboard.visibleRoleIds,
  });

  // The saved range stays selectable even when it is a custom one.
  const rangeOptions = timeRangeOptions({ current: dashboard.settings.timeRange });

  const exportJson = () => JSON.stringify(toDashboardExport({ dashboard }), null, 2);

  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        const { from, to } = parseTimeRangeKey({ key: rangeKey });
        onApply({
          title: title.trim() || dashboard.title,
          description: description.trim() === "" ? null : description.trim(),
          tags: parseTags(tags),
          settings: { timeRange: { from, to }, refreshSeconds: Number(refresh) },
          ...sharing,
        });
        onOpenChange(false);
      }}
    >
      <DialogHeader>
        <DialogTitle>Dashboard settings</DialogTitle>
        <DialogDescription>Changes apply to the draft; save the dashboard to keep them.</DialogDescription>
      </DialogHeader>

      <div className="grid gap-2">
        <Label htmlFor={`${ids}-title`}>Title</Label>
        <Input
          id={`${ids}-title`}
          value={title}
          maxLength={200}
          onChange={(e) => setTitle(e.target.value)}
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor={`${ids}-description`}>Description</Label>
        <Textarea
          id={`${ids}-description`}
          rows={3}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor={`${ids}-tags`}>Tags</Label>
        <Input
          id={`${ids}-tags`}
          value={tags}
          placeholder="prod, api"
          onChange={(e) => setTags(e.target.value)}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="Default time range"
          value={rangeKey}
          options={rangeOptions}
          onChange={setRangeKey}
        />
        <SelectField
          label="Default auto refresh"
          value={refresh}
          options={REFRESH_INTERVALS.map((r) => ({ id: String(r.seconds), label: r.label }))}
          onChange={setRefresh}
        />
      </div>

      <SharingSection
        dashboardId={dashboard.id}
        visibility={sharing.visibility}
        visibleRoleIds={sharing.visibleRoleIds}
        onChange={setSharing}
        dataSourceIds={panelDataSourceIds({ panels: dashboard.panels })}
      />

      <div className="space-y-2 rounded-lg border border-border bg-surface-inset p-3">
        <p className="text-sm font-medium">Export</p>
        <p className="text-xs text-muted-foreground">
          The JSON model holds panels and settings, not the system. Import it into any system.
        </p>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="gap-1.5"
            onClick={() => {
              void navigator.clipboard.writeText(exportJson()).then(() => {
                toastSuccess(toast, "Dashboard JSON copied");
              });
            }}
          >
            <Copy className="h-4 w-4" />
            Copy JSON
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="gap-1.5"
            onClick={() => {
              const blob = new Blob([exportJson()], { type: "application/json" });
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = `${slugify(dashboard.title)}.json`;
              a.click();
              URL.revokeObjectURL(url);
            }}
          >
            <Download className="h-4 w-4" />
            Download
          </Button>
        </div>
      </div>

      <DialogFooter className="sm:justify-between">
        {onDelete ? (
          <Button
            type="button"
            variant="ghost"
            className="gap-1.5 text-destructive hover:text-destructive"
            onClick={onDelete}
          >
            <Trash2 className="h-4 w-4" />
            Delete dashboard
          </Button>
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit">Apply</Button>
        </div>
      </DialogFooter>
    </form>
  );
};

export const DashboardSettingsDialog: React.FC<DashboardSettingsDialogProps> = ({
  open,
  ...rest
}) => (
  <Dialog open={open} onOpenChange={rest.onOpenChange}>
    <DialogContent size="lg" className="max-h-[90dvh] overflow-y-auto">{open && <SettingsForm {...rest} />}</DialogContent>
  </Dialog>
);
