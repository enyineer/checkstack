import React, { useState } from "react";
import { Eye, EyeOff, Plus } from "lucide-react";
import {
  SECRET_CLEAR_SENTINEL,
  isSecretClearSentinel,
  isStoredSecretMarker,
} from "@checkstack/common";

import { cn, focusRing, linkClass, touchTarget, touchTargetHeight } from "../../utils";
import { Button } from "../Button";
import { FormRow } from "../FormRow";
import { Input } from "../Input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../Select";
import { Textarea } from "../Textarea";
import { ArrayItemRow } from "./ArrayItemRow";
import type { FieldRow } from "./fieldRow.logic";
import { fieldPlaceholder, secretReference, secretReferenceName } from "./fieldHints.logic";
import type { JsonSchemaProperty } from "./types";

/**
 * Shared visibility toggle button for secret fields. Centered on the input's
 * vertical midpoint (never a fixed `top-*` offset, which drifts with the
 * control height); `multiline` pins it to the first line of a textarea.
 */
export const VisibilityToggle: React.FC<{
  visible: boolean;
  onToggle: () => void;
  multiline?: boolean;
}> = ({ visible, onToggle, multiline = false }) => (
  <button
    type="button"
    onClick={onToggle}
    aria-label={visible ? "Hide value" : "Show value"}
    aria-pressed={visible}
    data-visibility-toggle=""
    className={
      multiline
        ? cn(focusRing, touchTarget, "absolute right-1 top-1 flex size-6 items-center justify-center rounded text-muted-foreground hover:text-foreground")
        : cn(focusRing, touchTarget, "absolute right-1 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:text-foreground")
    }
  >
    {visible ? (
      <EyeOff className="h-4 w-4" aria-hidden="true" />
    ) : (
      <Eye className="h-4 w-4" aria-hidden="true" />
    )}
  </button>
);

/**
 * State for a secret field whose value may be an opaque stored-secret marker
 * (`isStoredSecretMarker`): the read path returned a handle, not the value. The
 * marker text is NEVER displayed. Until the operator chooses Replace, the field
 * shows "Stored secret"; while replacing, an empty input stands in for it and an
 * emptied input falls back to the marker, so untouched means "keep".
 */
function useStoredSecretMarker({
  value,
  onChange,
}: {
  value: unknown;
  onChange: (val: unknown) => void;
}) {
  const [storedMarker, setStoredMarker] = useState<string | undefined>(
    isStoredSecretMarker(value) ? value : undefined,
  );
  const [replacing, setReplacing] = useState(false);
  // Remember the latest marker the field was given (render-phase update, not
  // an effect), so Undo / "Keep stored secret" can restore it.
  if (isStoredSecretMarker(value) && value !== storedMarker) {
    setStoredMarker(value);
  }

  return {
    hasStoredMarker: storedMarker !== undefined,
    showStored: isStoredSecretMarker(value) && !replacing,
    /** The text an input may show: never the marker. */
    inputValue: (raw: string): string => (isStoredSecretMarker(raw) ? "" : raw),
    startReplace: () => setReplacing(true),
    keepStored: () => {
      setReplacing(false);
      if (storedMarker !== undefined) onChange(storedMarker);
    },
    /** Typed input; an emptied input while replacing keeps the stored marker. */
    change: (next: string) => {
      onChange(next === "" && storedMarker !== undefined ? storedMarker : next);
    },
    undoClear: () => {
      setReplacing(false);
      onChange(storedMarker ?? "");
    },
  };
}

/** "Stored secret" box with Replace / Clear. Never shows the marker text. */
const StoredSecretMarkerBox: React.FC<{
  id: string;
  onReplace: () => void;
  onClear: () => void;
}> = ({ id, onReplace, onClear }) => (
  <div
    id={id}
    className="flex items-center justify-between gap-2 rounded-md border border-input bg-surface-inset px-3 py-1.5"
  >
    <span className="text-sm text-muted-foreground">Stored secret</span>
    <div className="flex items-center gap-1.5">
      <Button size="sm" variant="secondary" onClick={onReplace}>
        Replace
      </Button>
      <Button size="sm" variant="ghost" onClick={onClear}>
        Clear
      </Button>
    </div>
  </div>
);

/**
 * Secret field component with password visibility toggle.
 * Extracted to keep hooks at component top level.
 */
export const SecretField: React.FC<{
  id: string;
  /** The label line, help and error of the field (see `FieldRow`). */
  row: FieldRow;
  value: string;
  propSchema?: JsonSchemaProperty;
  storedSecret?: boolean;
  clearableSecret?: boolean;
  /** Offer "use a stored secret" (`${{ secrets.NAME }}`). */
  allowReference?: boolean;
  /** Stored secret names to pick from. */
  secretNames?: readonly string[];
  onChange: (val?: unknown) => void;
}> = ({
  id,
  row,
  value,
  propSchema,
  storedSecret,
  clearableSecret,
  allowReference,
  secretNames,
  onChange,
}) => {
  const [showPassword, setShowPassword] = useState(false);
  const marker = useStoredSecretMarker({ value, onChange });
  const referenced = allowReference ? secretReferenceName(value) : undefined;
  if (allowReference && referenced !== undefined) {
    return (
      <FormRow {...row} htmlFor={id}>
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 rounded-md border border-input bg-surface-inset px-3 py-1.5">
            <span id={id} className="text-sm">
              Uses the stored secret <span className="font-mono">{referenced}</span>
            </span>
            <Button type="button" variant="ghost" size="sm" onClick={() => onChange()}>
              Change
            </Button>
          </div>
        </div>
      </FormRow>
    );
  }
  const isCleared = isSecretClearSentinel(value);
  // While flagged for clearing, the sentinel is the field value - never show
  // it in the input. A stored-secret marker is never shown either.
  const currentValue = isCleared ? "" : marker.inputValue(value || "");
  const hasExistingValue = currentValue.length > 0;
  const isStored = storedSecret || marker.hasStoredMarker;

  return (
    <FormRow {...row} htmlFor={id}>
      <div className="space-y-2">
        {marker.showStored ? (
          <StoredSecretMarkerBox
            id={id}
            onReplace={marker.startReplace}
            onClear={() => onChange(SECRET_CLEAR_SENTINEL)}
          />
        ) : (
          <div className="relative">
            <Input
              id={id}
              type={showPassword ? "text" : "password"}
              value={currentValue}
              onChange={(e) => marker.change(e.target.value)}
              placeholder={
                isCleared
                  ? "Secret will be cleared on save"
                  : isStored
                    ? "••••••••"
                    : propSchema && fieldPlaceholder({ propSchema })
              }
              invalid={row.error !== undefined}
              aria-describedby={row.errorId}
              className="pr-10"
            />
            <VisibilityToggle
              visible={showPassword}
              onToggle={() => setShowPassword(!showPassword)}
            />
          </div>
        )}
        {allowReference && !marker.showStored && (secretNames?.length ?? 0) > 0 && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span>Or use a stored secret:</span>
            <Select onValueChange={(name) => onChange(secretReference(name))}>
              <SelectTrigger controlSize="sm" className="w-56" aria-label={`Stored secret for ${row.label}`}>
                <SelectValue placeholder="Pick a stored secret" />
              </SelectTrigger>
              <SelectContent>
                {(secretNames ?? []).map((name) => (
                  <SelectItem key={name} value={name}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        {!marker.showStored && (
          <StoredSecretControls
            storedSecret={isStored}
            clearableSecret={clearableSecret || marker.hasStoredMarker}
            isCleared={isCleared}
            hasInput={hasExistingValue}
            onClear={() => onChange(SECRET_CLEAR_SENTINEL)}
            onUndoClear={marker.undoClear}
            onKeepStored={marker.hasStoredMarker ? marker.keepStored : undefined}
          />
        )}
      </div>
    </FormRow>
  );
};

/**
 * A record whose VALUES are secrets: a name and a masked value per entry.
 * Removing an entry removes its stored secret; an entry left blank keeps it.
 */
export const SecretRecordField: React.FC<{
  id: string;
  /** The label line, help and error of the field (see `FieldRow`). */
  row: FieldRow;
  value: Record<string, unknown>;
  path: string;
  storedSecretPaths?: ReadonlySet<string>;
  onChange: (val?: unknown) => void;
}> = ({
  id,
  row,
  value,
  path,
  storedSecretPaths,
  onChange,
}) => {
  const [name, setName] = useState("");
  const newName = name.trim();
  const canAdd = newName !== "" && !Object.hasOwn(value, newName);
  return (
    <FormRow {...row} htmlFor={`${id}-new`}>
      <div className="space-y-2">
        {Object.entries(value).map(([key, entry]) => (
          <ArrayItemRow
            key={key}
            item={entry}
            isObject={false}
            label={key}
            onRemove={() =>
              onChange(
                Object.fromEntries(
                  Object.entries(value).filter(([other]) => other !== key),
                ),
              )
            }
          >
            <SecretField
              id={`${id}.${key}`}
              row={{ label: key }}
              value={typeof entry === "string" ? entry : ""}
              storedSecret={storedSecretPaths?.has(`${path}.${key}`)}
              onChange={(next) => onChange({ ...value, [key]: next ?? "" })}
            />
          </ArrayItemRow>
        ))}
        <div className="flex items-center gap-2">
          <Input
            id={`${id}-new`}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Name"
            aria-label={`Name of the new entry in ${row.label}`}
          />
          <Button
            type="button"
            variant="secondary"
            disabled={!canAdd}
            onClick={() => {
              onChange({ ...value, [newName]: "" });
              setName("");
            }}
          >
            <Plus className="h-4 w-4" />
            Add
          </Button>
        </div>
      </div>
    </FormRow>
  );
};

/**
 * Sub-line beneath a secret input that explains the EDIT-mode "keep existing"
 * behavior and, for an optional stored secret, offers Clear / Undo. Renders
 * nothing in create mode or when the operator is actively typing a new value.
 */
const StoredSecretControls: React.FC<{
  storedSecret?: boolean;
  clearableSecret?: boolean;
  isCleared: boolean;
  hasInput: boolean;
  onClear: () => void;
  onUndoClear: () => void;
  /** Offered while replacing a stored-secret marker: go back to "Stored secret". */
  onKeepStored?: () => void;
}> = ({
  storedSecret,
  clearableSecret,
  isCleared,
  hasInput,
  onClear,
  onUndoClear,
  onKeepStored,
}) => {
  if (isCleared) {
    return (
      <div className="flex items-center gap-2">
        <p className="text-xs text-destructive">
          Stored secret will be removed on save.
        </p>
        <button
          type="button"
          onClick={onUndoClear}
          className={cn(linkClass, focusRing, touchTargetHeight, "rounded text-xs")}
        >
          Undo
        </button>
      </div>
    );
  }
  const keepButton = onKeepStored ? (
    <button
      type="button"
      onClick={onKeepStored}
      className={cn(linkClass, focusRing, touchTargetHeight, "rounded text-xs")}
    >
      Keep stored secret
    </button>
  ) : null;
  if (hasInput && keepButton) {
    return <div className="flex items-center gap-2">{keepButton}</div>;
  }
  // Only relevant for a stored secret the operator has not started replacing.
  if (!storedSecret || hasInput) return null;
  return (
    <div className="flex items-center gap-2">
      <p className="text-xs text-muted-foreground">
        A value is stored. Leave empty to keep it.
      </p>
      {clearableSecret && (
        <button
          type="button"
          onClick={onClear}
          className={cn(focusRing, touchTargetHeight, "rounded text-xs text-destructive underline underline-offset-2 hover:decoration-2")}
        >
          Clear
        </button>
      )}
      {keepButton}
    </div>
  );
};

/**
 * Secret textarea field for multi-line secrets (e.g., PEM certificates).
 * Renders a textarea with a visibility toggle and secret-like behavior.
 */
export const SecretTextareaField: React.FC<{
  id: string;
  /** The label line, help and error of the field (see `FieldRow`). */
  row: FieldRow;
  value: string;
  propSchema?: JsonSchemaProperty;
  storedSecret?: boolean;
  clearableSecret?: boolean;
  onChange: (val: unknown) => void;
}> = ({
  id,
  row,
  value,
  propSchema,
  storedSecret,
  clearableSecret,
  onChange,
}) => {
  const [showContent, setShowContent] = useState(false);
  const marker = useStoredSecretMarker({ value, onChange });
  const isCleared = isSecretClearSentinel(value);
  const currentValue = isCleared ? "" : marker.inputValue(value || "");
  const hasExistingValue = currentValue.length > 0;
  const isStored = storedSecret || marker.hasStoredMarker;
  const placeholder = isCleared
    ? "Secret will be cleared on save"
    : isStored
      ? "Leave empty to keep the stored value"
      : propSchema && fieldPlaceholder({ propSchema });

  if (marker.showStored) {
    return (
      <FormRow {...row} htmlFor={id}>
        <div className="space-y-2">
          <StoredSecretMarkerBox
            id={id}
            onReplace={marker.startReplace}
            onClear={() => onChange(SECRET_CLEAR_SENTINEL)}
          />
        </div>
      </FormRow>
    );
  }

  return (
    <FormRow {...row} htmlFor={id}>
      <div className="space-y-2">
        <div className="relative">
          {showContent ? (
            <Textarea
              id={id}
              value={currentValue}
              onChange={(e) => marker.change(e.target.value)}
              placeholder={placeholder}
              aria-invalid={row.error !== undefined}
              aria-describedby={row.errorId}
              rows={5}
              className="pr-10 font-mono text-xs"
            />
          ) : (
            <Textarea
              id={id}
              value={currentValue ? "••••••••••••••••••••" : ""}
              onChange={(e) => {
                // If user types/pastes into masked field, switch to visible mode
                const newVal = e.target.value.replaceAll("•", "");
                if (newVal) {
                  setShowContent(true);
                  onChange(newVal);
                }
              }}
              onPaste={(e) => {
                // On paste, switch to visible mode and use pasted content
                e.preventDefault();
                const pastedText = e.clipboardData.getData("text");
                if (pastedText) {
                  setShowContent(true);
                  onChange(pastedText);
                }
              }}
              placeholder={placeholder}
              aria-invalid={row.error !== undefined}
              aria-describedby={row.errorId}
              rows={3}
              className="pr-10"
              readOnly={!!currentValue}
            />
          )}
          <VisibilityToggle
            visible={showContent}
            onToggle={() => setShowContent(!showContent)}
            multiline
          />
        </div>
        <StoredSecretControls
          storedSecret={isStored}
          clearableSecret={clearableSecret || marker.hasStoredMarker}
          isCleared={isCleared}
          hasInput={hasExistingValue}
          onClear={() => onChange(SECRET_CLEAR_SENTINEL)}
          onUndoClear={marker.undoClear}
          onKeepStored={marker.hasStoredMarker ? marker.keepStored : undefined}
        />
      </div>
    </FormRow>
  );
};
