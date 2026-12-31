import { useId, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import {
  Button,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  cn,
} from "@checkstack/ui";
import type { AiPermissionMode } from "@checkstack/ai-common";
import { PERMISSION_MODE_OPTIONS, deriveModeToggleValue } from "../lib/mode-toggle.logic";

interface Option {
  value: string;
  label: string;
}

function SettingSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string | undefined;
  options: ReadonlyArray<Option>;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="min-w-0 space-y-1">
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        {label}
      </Label>
      <Select value={value ?? null} onValueChange={(next) => next && onChange(next)}>
        <SelectTrigger id={id} aria-label={label} className="w-full">
          <SelectValue placeholder="Choose" />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export interface ChatSettingsProps {
  /** The narrow side panel: always folded into one line first. */
  compact: boolean;
  connections: ReadonlyArray<Option>;
  connectionId: string | undefined;
  onConnectionChange: (id: string) => void;
  models: ReadonlyArray<string>;
  model: string | undefined;
  onModelChange: (model: string) => void;
  permissionMode: AiPermissionMode;
  onPermissionModeChange: (mode: AiPermissionMode) => void;
}

/**
 * Which AI answers and how changes are made. Side by side on a wide page; in
 * the panel and on a phone one line says it and opens the selects, so the chat
 * keeps the screen. Deleting always asks, whatever is chosen here.
 */
export function ChatSettings({
  compact,
  connections,
  connectionId,
  onConnectionChange,
  models,
  model,
  onModelChange,
  permissionMode,
  onPermissionModeChange,
}: ChatSettingsProps) {
  const [open, setOpen] = useState(false);
  const fieldsId = useId();
  const summary = [
    connections.find((entry) => entry.value === connectionId)?.label,
    model,
    PERMISSION_MODE_OPTIONS.find((entry) => entry.value === permissionMode)?.label,
  ]
    .filter(Boolean)
    .join(", ");
  const Chevron = open ? ChevronUp : ChevronDown;
  return (
    <div className="border-b border-border p-2">
      <Button
        variant="ghost"
        size="sm"
        aria-expanded={open}
        aria-controls={fieldsId}
        onClick={() => setOpen((current) => !current)}
        className={cn(
          "h-auto w-full justify-between gap-2 whitespace-normal py-1 text-left font-normal text-muted-foreground [overflow-wrap:anywhere]",
          !compact && "lg:hidden",
        )}
      >
        <span className="min-w-0">
          <span className="sr-only">Chat settings: </span>
          {summary}
        </span>
        <Chevron className="h-4 w-4 shrink-0" aria-hidden />
      </Button>
      <div
        id={fieldsId}
        className={cn(
          "gap-2",
          open ? "grid pt-2" : "hidden",
          !compact && "lg:grid lg:grid-cols-3 lg:pt-0",
        )}
      >
        <SettingSelect
          label="AI connection"
          value={connectionId}
          options={connections}
          onChange={onConnectionChange}
        />
        <SettingSelect
          label="Model"
          value={model}
          options={models.map((entry) => ({ value: entry, label: entry }))}
          onChange={onModelChange}
        />
        <SettingSelect
          label="Changes"
          value={permissionMode}
          options={PERMISSION_MODE_OPTIONS}
          onChange={(value) =>
            onPermissionModeChange(deriveModeToggleValue({ conversationMode: value }))
          }
        />
      </div>
    </div>
  );
}
