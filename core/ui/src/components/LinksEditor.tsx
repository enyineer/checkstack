import { useState } from "react";
import { requiredMessage } from "@checkstack/common";
import type { ReactNode } from "react";
import { ExternalLink, Plus } from "lucide-react";
import { ActionIcon } from "./ActionIcon";
import { Button } from "./Button";
import { SaveChangesButton } from "./SaveChangesButton";
import { CancelButton } from "./CancelButton";
import { DeleteIconButton, IconButton } from "./IconButton";
import { Input } from "./Input";
import { Label } from "./Label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./Select";
import { FormGrid, FormRow } from "./FormRow";
import { cn, linkClass, touchTargetHeight } from "../utils";

export interface HotLink {
  id: string;
  label: string | null;
  url: string;
  /**
   * Optional audience for the link. Only meaningful when the parent passes the
   * `visibility` prop (e.g. incident / maintenance links). Left generic so the
   * catalog usage - which has no visibility concept - is unaffected.
   */
  visibility?: string;
}

/**
 * Optional visibility control for the links editor. When supplied, the add form
 * gains an audience select and each row renders a badge for its visibility. The
 * owning plugin owns the option set and the badge presentation.
 */
export interface LinksEditorVisibility {
  options: { value: string; label: string }[];
  /** Default selected value for a newly-added link. */
  default: string;
  /** Renders a per-row badge for a link's visibility (lock / eye chip). */
  renderBadge?: (visibility: string) => ReactNode;
}

// Parse a user-supplied URL and return its canonicalized form ONLY when the
// scheme is `http:` / `https:`. Returns `undefined` for any other scheme
// (`javascript:`, `data:`, `vbscript:`, etc.) so callers can refuse to
// render an anchor at all. The returned string is `URL.toString()` — i.e.
// a re-serialized URL — so taint analysis sees a fresh, sanitized value
// rather than the raw input flowing through. CodeQL js/xss-through-dom.
function safeHref(raw: string): string | undefined {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export interface LinksEditorProps<T extends HotLink> {
  /** Currently attached links. */
  links: T[];
  /** Whether the current user is allowed to add/remove links. */
  canManage?: boolean;
  /** Called when the user submits a new link. Should resolve when persisted. */
  onAdd: (props: {
    label?: string;
    url: string;
    visibility?: string;
  }) => Promise<void> | void;
  /**
   * Optional: called when the user saves edits to an existing link. When
   * supplied, each row gains an inline "edit" affordance (label / URL, plus
   * visibility when the `visibility` prop is set). Omit to keep links
   * add/remove-only.
   */
  onEdit?: (props: {
    id: string;
    /** `null` when the label was emptied. */
    label: string | null;
    url: string;
    visibility?: string;
  }) => Promise<void> | void;
  /** Called when the user removes a link. */
  onRemove: (link: T) => Promise<void> | void;
  /** Whether an add or remove mutation is currently in flight. */
  pending?: boolean;
  /** Heading shown above the list. Defaults to "Links". */
  title?: string;
  /** Help text under the heading. */
  description?: string;
  /**
   * Suppress the heading row entirely - for hosts (e.g. a "Manage links"
   * dialog) whose own title already names the surface. `description` still
   * renders when provided.
   */
  hideTitle?: boolean;
  /**
   * Opt-in per-link visibility control. Omit for surfaces (e.g. catalog) that
   * have no audience concept - the editor then behaves exactly as before.
   */
  visibility?: LinksEditorVisibility;
}

/**
 * Inline editor for a list of free-form links (e.g. Jira tickets,
 * dashboards, runbooks). Used by the incident, maintenance, and catalog
 * plugins — the parent owns the data + mutation wiring; this component is
 * pure presentation.
 */
// Validate a user-supplied URL, returning either the trimmed URL or an error
// message. Shared by the add form and the inline edit form so both refuse the
// same unsafe / malformed input before the server roundtrip.
function validateLinkUrl(raw: string): { url: string } | { error: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { error: requiredMessage({ field: "URL" }) };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { error: "Enter a full URL, e.g. https://example.com." };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { error: "Enter a URL that starts with http:// or https://." };
  }
  return { url: trimmed };
}

export function LinksEditor<T extends HotLink>({
  links,
  canManage = true,
  onAdd,
  onEdit,
  onRemove,
  pending,
  title = "Links",
  description,
  hideTitle = false,
  visibility,
}: LinksEditorProps<T>) {
  const [label, setLabel] = useState("");
  const [url, setUrl] = useState("");
  const [linkVisibility, setLinkVisibility] = useState(
    visibility?.default ?? "",
  );
  const [error, setError] = useState<string | undefined>();
  // The add form opens on demand: a list with no links is not an open form.
  const [adding, setAdding] = useState(false);

  // Inline edit state (only used when `onEdit` is supplied). `editingId` is the
  // link currently being edited; the edit-form fields mirror the add form.
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState("");
  const [editUrl, setEditUrl] = useState("");
  const [editVisibility, setEditVisibility] = useState("");
  const [editError, setEditError] = useState<string | undefined>();

  const beginEdit = (link: T) => {
    setEditingId(link.id);
    setEditLabel(link.label ?? "");
    setEditUrl(link.url);
    setEditVisibility(link.visibility ?? visibility?.default ?? "");
    setEditError(undefined);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditError(undefined);
  };

  const handleSaveEdit = async () => {
    if (!onEdit || editingId === null) return;
    const result = validateLinkUrl(editUrl);
    if ("error" in result) {
      setEditError(result.error);
      return;
    }
    setEditError(undefined);
    await onEdit({
      id: editingId,
      label: editLabel.trim() || null,
      url: result.url,
      visibility: visibility ? editVisibility : undefined,
    });
    setEditingId(null);
  };

  const handleAdd = async () => {
    const result = validateLinkUrl(url);
    if ("error" in result) {
      setError(result.error);
      return;
    }
    setError(undefined);
    await onAdd({
      label: label.trim() || undefined,
      url: result.url,
      visibility: visibility ? linkVisibility : undefined,
    });
    setLabel("");
    setUrl("");
    setLinkVisibility(visibility?.default ?? "");
    setAdding(false);
  };

  return (
    <div className="space-y-3">
      {(!hideTitle || description) && (
        <div>
          {!hideTitle && <Label>{title}</Label>}
          {description && (
            <p className="text-xs text-muted-foreground mt-1">{description}</p>
          )}
        </div>
      )}

      {links.length > 0 ? (
        <div className="divide-y divide-border rounded-lg border border-border bg-card">
          {links.map((link) => {
            const href = safeHref(link.url);
            // Inline edit form for THIS link (only when onEdit is supplied and
            // the row is the one being edited).
            if (onEdit && canManage && editingId === link.id) {
              return (
                <div key={link.id} className="p-3 space-y-3">
                  <FormGrid className="sm:grid-cols-[1fr_2fr]">
                    <FormRow label="Label" optional htmlFor={`edit-label-${link.id}`}>
                      <Input
                        id={`edit-label-${link.id}`}
                        placeholder="e.g. Jira ticket"
                        value={editLabel}
                        onChange={(e) => setEditLabel(e.target.value)}
                      />
                    </FormRow>
                    <FormRow label="URL" required htmlFor={`edit-url-${link.id}`} error={editError} errorId={`edit-url-${link.id}-error`}>
                      <Input
                        id={`edit-url-${link.id}`}
                        placeholder="https://example.com/..."
                        invalid={editError !== undefined}
                        aria-describedby={editError ? `edit-url-${link.id}-error` : undefined}
                        value={editUrl}
                        onChange={(e) => setEditUrl(e.target.value)}
                      />
                    </FormRow>
                  </FormGrid>
                  {visibility && (
                    <FormRow label="Visibility" htmlFor={`edit-visibility-${link.id}`}>
                      <Select
                        value={editVisibility}
                        onValueChange={setEditVisibility}
                      >
                        <SelectTrigger id={`edit-visibility-${link.id}`}>
                          <SelectValue placeholder="Choose a visibility" />
                        </SelectTrigger>
                        <SelectContent>
                          {visibility.options.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value}>
                              {opt.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </FormRow>
                  )}
                  <div className="flex gap-2 justify-end">
                    <CancelButton size="sm" onClick={cancelEdit} disabled={pending} />
                    <SaveChangesButton
                      size="sm"
                      dirty={
                        editLabel !== (link.label ?? "") ||
                        editUrl !== link.url ||
                        editVisibility !== (link.visibility ?? visibility?.default ?? "")
                      }
                      pending={pending}
                      onSave={() => void handleSaveEdit()}
                    />
                  </div>
                </div>
              );
            }
            return (
              <div
                key={link.id}
                className="flex items-center justify-between p-3 gap-2"
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <ExternalLink className="h-4 w-4 text-muted-foreground shrink-0" />
                  <div className="min-w-0">
                    {href ? (
                      <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={cn(linkClass, touchTargetHeight, "block truncate text-sm [@media(pointer:coarse)]:content-center")}
                      >
                        {link.label ?? link.url}
                      </a>
                    ) : (
                      <span
                        className="text-sm text-muted-foreground truncate block"
                        title="Unsafe URL scheme - link disabled"
                      >
                        {link.label ?? link.url}
                      </span>
                    )}
                    {link.label && (
                      <span className="text-xs text-muted-foreground truncate block">
                        {link.url}
                      </span>
                    )}
                  </div>
                </div>
                {visibility?.renderBadge && link.visibility && (
                  <div className="shrink-0">
                    {visibility.renderBadge(link.visibility)}
                  </div>
                )}
                {canManage && onEdit && (
                  <IconButton
                    icon={<ActionIcon kind="edit" className="" />}
                    label={`Edit ${link.label ?? link.url}`}
                    onClick={() => beginEdit(link)}
                    disabled={pending}
                  />
                )}
                {canManage && (
                  <DeleteIconButton
                    label={`Remove ${link.label ?? link.url}`}
                    onClick={() => void onRemove(link)}
                    disabled={pending}
                  />
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">No links yet</p>
      )}

      {canManage && !adding && (
        <Button variant="secondary" size="sm" onClick={() => setAdding(true)} disabled={pending}>
          <Plus className="h-4 w-4" />
          Add link
        </Button>
      )}

      {canManage && adding && (
        <div className="border rounded-lg bg-card p-4 space-y-3">
          <FormGrid className="sm:grid-cols-[1fr_2fr]">
            <FormRow label="Label" optional htmlFor="hotlink-label">
              <Input
                id="hotlink-label"
                placeholder="e.g. Jira ticket"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
              />
            </FormRow>
            <FormRow label="URL" required htmlFor="hotlink-url" error={error} errorId="hotlink-url-error">
              <Input
                id="hotlink-url"
                placeholder="https://example.com/..."
                invalid={error !== undefined}
                aria-describedby={error ? "hotlink-url-error" : undefined}
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
            </FormRow>
          </FormGrid>
          {visibility && (
            <FormRow label="Visibility" htmlFor="hotlink-visibility">
              <Select
                value={linkVisibility}
                onValueChange={setLinkVisibility}
              >
                <SelectTrigger id="hotlink-visibility">
                  <SelectValue placeholder="Choose a visibility" />
                </SelectTrigger>
                <SelectContent>
                  {visibility.options.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormRow>
          )}
          <div className="flex gap-2">
            <Button
              onClick={() => void handleAdd()}
              disabled={pending}
              size="sm"
            >
              <Plus className="h-4 w-4" />
              Add link
            </Button>
            <CancelButton
              size="sm"
              onClick={() => {
                setAdding(false);
                setError(undefined);
              }}
              disabled={pending}
            />
          </div>
        </div>
      )}
    </div>
  );
}
