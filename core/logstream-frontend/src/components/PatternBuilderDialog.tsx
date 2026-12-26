import React, { useState } from "react";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import {
  QueryErrorState,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  Button,
  Textarea,
  Label,
  FormError,
  Chip,
  Panel,
  Spinner,
  ResultViewer,
  DialogCancel,
} from "@checkstack/ui";
import { userFacingErrorText, doneText } from "@checkstack/common";
import { LogstreamApi } from "@checkstack/logstream-common";
import { Sparkles } from "lucide-react";
import { useDebouncedValue } from "@checkstack/ui";
import {
  WILDCARD,
  canSavePattern,
  chipsToTemplate,
  patternPreviewEnvelope,
  templateToChips,
  toggleChip,
  type PatternChip,
} from "../lib/pattern-builder";

/** How many recent lines the live preview tests against (server default). */
const PREVIEW_SAMPLE_LIMIT = 100;
/** Debounce before re-running the live preview as the operator edits. */
const PREVIEW_DEBOUNCE_MS = 400;
/** Max chars a pasted line may carry (matches the `maskLine` proc's cap). */
const MAX_PASTE_CHARS = 32_768;

export interface PatternBuilderDialogProps {
  streamId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * A MASKED template to seed the chips from (e.g. an existing pattern's
   * template when entering from a log row). When present the builder opens
   * straight into the chip editor; when empty it opens on the paste box (if
   * `maskLine` is available) or advanced mode.
   */
  initialTemplate?: string;
  /**
   * Convert a raw pasted log line into a masked template, server-side (the
   * `maskLine` proc). Masking MUST run on the backend so the builder can never
   * drift from the ingest matcher, so when this is omitted the paste box is
   * hidden and the pattern is typed by hand instead.
   */
  maskLine?: (body: string) => Promise<string>;
  /** Called with the new pattern id so the Patterns tab can highlight it. */
  onCreated?: (patternId: string) => void;
}

/**
 * The custom-pattern builder. An operator shapes a pattern by clicking the parts
 * of a log line that vary (each becomes a `<*>` wildcard); a debounced live
 * preview shows how many recent lines the candidate matches. The template is
 * authored entirely in the masked-token space (chips ARE the masked tokens), so
 * what the builder sends to `createPattern` is exactly what the ingest matcher
 * compares against.
 */
export function PatternBuilderDialog({
  streamId,
  open,
  onOpenChange,
  initialTemplate,
  maskLine,
  onCreated,
}: PatternBuilderDialogProps) {
  const client = usePluginClient(LogstreamApi);

  // Chips are the canonical state: they carry each token's original literal even
  // while it is toggled to a wildcard, so toggling back restores it (a template
  // string alone would lose it). Advanced mode edits a raw template directly.
  const [chips, setChips] = useState<PatternChip[]>([]);
  const [advanced, setAdvanced] = useState(false);
  const [rawTemplate, setRawTemplate] = useState("");
  const [pasteInput, setPasteInput] = useState("");
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [pasting, setPasting] = useState(false);
  const [conflictError, setConflictError] = useState<string | null>(null);
  // Why Create did nothing (no pattern yet, or only wildcards), shown inline.
  const [blockedReason, setBlockedReason] = useState<string | null>(null);

  // Seed (and re-seed) the builder whenever it opens or its seed template
  // changes. Chips carry the masked tokens; advanced mode is the fallback when
  // there is no seed and no way to mask a pasted line. The effect depends on the
  // PRESENCE of `maskLine` (a stable boolean), never its identity - an inline
  // callback from the parent would otherwise re-run this every render and wipe
  // in-progress edits.
  const canMask = Boolean(maskLine);
  React.useEffect(() => {
    if (!open) return;
    const template = initialTemplate?.trim() ?? "";
    setChips(template.length > 0 ? templateToChips(template) : []);
    setRawTemplate(template);
    setAdvanced(template.length === 0 && !canMask);
    setPasteInput("");
    setPasteError(null);
    setPasting(false);
    setConflictError(null);
    setBlockedReason(null);
  }, [open, initialTemplate, canMask]);

  const template = advanced ? rawTemplate : chipsToTemplate(chips);
  const canSave = advanced
    ? canSavePattern(templateToChips(rawTemplate))
    : canSavePattern(chips);

  const createMutation = client.createPattern.useGatedMutation({
    gateInput: { streamId },
    toast: { ok: doneText({ thing: "Pattern", done: "created" }) },
    onSuccess: (pattern) => {
      onCreated?.(pattern.id);
      onOpenChange(false);
    },
    onError: (error) => {
      // A failure (a duplicate template is a friendly 409) shows the server's
      // message inline rather than as a toast, right above the buttons.
      setConflictError(
        userFacingErrorText({ error, fallback: "Could not create the pattern." }),
      );
    },
  });

  const handleToggleChip = (index: number) => {
    setConflictError(null);
    setBlockedReason(null);
    setChips((current) => toggleChip(current, index));
  };

  const handlePaste = async () => {
    if (!maskLine) return;
    const body = pasteInput.trim();
    if (body.length === 0) {
      setPasteError("Paste a log line first.");
      return;
    }
    setPasting(true);
    setPasteError(null);
    try {
      const masked = await maskLine(body);
      setChips(templateToChips(masked));
      setPasteInput("");
    } catch (error) {
      setPasteError(userFacingErrorText({ error }));
    } finally {
      setPasting(false);
    }
  };

  const enterAdvanced = () => {
    setRawTemplate(chipsToTemplate(chips));
    setAdvanced(true);
  };
  const exitAdvanced = () => {
    setChips(templateToChips(rawTemplate));
    setAdvanced(false);
  };

  const showPasteBox = !advanced && chips.length === 0 && Boolean(maskLine);

  const handleSave = () => {
    if (createMutation.isPending) return;
    if (!canSave) {
      // Create stays enabled; pressing it says what is missing.
      setBlockedReason(
        template.trim() === ""
          ? "Enter a pattern first."
          : "Keep at least one fixed word: a pattern without one matches every line.",
      );
      return;
    }
    setBlockedReason(null);
    setConflictError(null);
    createMutation.mutate({ streamId, template: template.trim() });
  };

  /** Enter submits a single-line entry; Shift+Enter still adds a new line. */
  const submitOnEnter =
    (action: () => void) => (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        action();
      }
    };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Top-anchored: the chips, the live preview and inline errors change
          the height while the dialog is open. */}
      <DialogContent size="lg" anchor="top">
        <DialogHeader>
          <DialogTitle>New pattern</DialogTitle>
          <DialogDescription>
            {showPasteBox
              ? "Start from a log line you want to find again."
              : advanced
                ? "Type the words that stay the same. New lines that match belong to this pattern."
                : "Click the parts that change from line to line. New lines that match belong to this pattern."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {advanced ? (
            <div className="space-y-1.5">
              <Label htmlFor="pattern-raw-template">Pattern</Label>
              <Textarea
                id="pattern-raw-template"
                value={rawTemplate}
                onChange={(e) => {
                  setRawTemplate(e.target.value);
                  setConflictError(null);
                  setBlockedReason(null);
                }}
                onKeyDown={submitOnEnter(handleSave)}
                rows={3}
                placeholder="user <*> logged in from <*>"
                className="font-mono text-xs"
                autoFocus
              />
              <p className="text-xs text-muted-foreground">
                Write{" "}
                <code className="rounded bg-surface-inset px-1">{WILDCARD}</code>{" "}
                for each part that changes.
              </p>
            </div>
          ) : showPasteBox ? (
            <div className="space-y-1.5">
              <Label htmlFor="pattern-paste">Log line</Label>
              <Textarea
                id="pattern-paste"
                value={pasteInput}
                onChange={(e) => {
                  setPasteInput(e.target.value);
                  if (pasteError) setPasteError(null);
                  setBlockedReason(null);
                }}
                onKeyDown={submitOnEnter(() => void handlePaste())}
                rows={2}
                maxLength={MAX_PASTE_CHARS}
                placeholder="user 42 logged in from 10.0.0.1"
                className="font-mono text-xs"
                autoFocus
              />
              {pasteError && <FormError>{pasteError}</FormError>}
            </div>
          ) : chips.length > 0 ? (
            <ChipEditor chips={chips} onToggle={handleToggleChip} />
          ) : (
            <p className="rounded-md border bg-surface-inset p-3 text-sm text-muted-foreground">
              Choose "Type it by hand" below to write the pattern.
            </p>
          )}

          {!showPasteBox && (
            <LivePreview
              streamId={streamId}
              template={template}
              enabled={canSave}
            />
          )}

          <FormError>{blockedReason ?? conflictError}</FormError>
        </div>

        <DialogFooter className="sm:justify-between">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={advanced ? exitAdvanced : enterAdvanced}
          >
            {advanced ? "Back to clicking" : "Type it by hand"}
          </Button>
          <div className="flex gap-2">
            <DialogCancel
              onClick={() => onOpenChange(false)}
              disabled={createMutation.isPending}
            >
              Cancel
            </DialogCancel>
            {/* One main button per step (DEF-60). */}
            {showPasteBox ? (
              <Button
                type="button"
                onClick={() => void handlePaste()}
                disabled={pasting}
              >
                {pasting ? "Reading the line..." : "Next"}
              </Button>
            ) : (
              <Button
                type="button"
                onClick={handleSave}
                disabled={createMutation.isPending}
              >
                {createMutation.isPending ? "Creating..." : "Create pattern"}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** The clickable token chips. A literal toggles to a wildcard on click. */
function ChipEditor({
  chips,
  onToggle,
}: {
  chips: PatternChip[];
  onToggle: (index: number) => void;
}) {
  return (
    <div className="space-y-2">
      <Panel surface="inset" className="flex flex-wrap gap-1.5">
        {chips.map((chip, index) => {
          const key = `${index}:${chip.text}`;
          if (chip.isVariable) {
            return (
              <Chip
                key={key}
                selected
                disabled={!chip.toggleable}
                onClick={() => onToggle(index)}
                title={
                  chip.toggleable
                    ? "Can be anything. Click to make it a fixed word."
                    : "Found as a value, so it can always be anything."
                }
                icon={<Sparkles aria-hidden />}
                className="font-mono"
              >
                {chip.toggleable ? chip.text : "any value"}
              </Chip>
            );
          }
          return (
            <Chip
              key={key}
              onClick={() => onToggle(index)}
              title="Click if this part changes from line to line"
              className="font-mono"
            >
              {chip.text}
            </Chip>
          );
        })}
      </Panel>
      <p className="text-xs text-muted-foreground">
        Highlighted parts can be anything. Click a word to switch it.
      </p>
    </div>
  );
}

/** Debounced live match preview against the newest lines of the stream. */
function LivePreview({
  streamId,
  template,
  enabled,
}: {
  streamId: string;
  template: string;
  enabled: boolean;
}) {
  const client = usePluginClient(LogstreamApi);
  const debounced = useDebouncedValue(template.trim(), PREVIEW_DEBOUNCE_MS);
  const active = enabled && debounced.length > 0;

  const preview = client.testPattern.useGatedQuery(
    { streamId, template: debounced, sampleLimit: PREVIEW_SAMPLE_LIMIT },
    { enabled: active, keepPrevious: true },
  );
  const data = readyData(preview);

  if (!active) {
    return (
      <Panel surface="inset" className="text-xs text-muted-foreground">
        Keep at least one fixed word to see which lines match.
      </Panel>
    );
  }

  return (
    <Panel surface="inset" className="space-y-2">
      {/* A failed or denied preview says so; it never reads as "0 matches". */}
      {preview.state === "error" ? (
        <QueryErrorState
          compact
          className="text-xs"
          error={preview.error}
          resource="the matching lines"
          hint="You can still create the pattern."
          onRetry={() => void preview.refetch()}
        />
      ) : preview.state === "denied" ? (
        <p className="text-xs text-muted-foreground">
          You do not have access to the lines. You can still create the pattern.
        </p>
      ) : (
        <>
          {preview.state === "loading" && (
            <Spinner label="Checking recent lines..." />
          )}
          {data && (
            <ResultViewer
              density="compact"
              result={patternPreviewEnvelope({
                matchCount: data.matchCount,
                sampleLimit: PREVIEW_SAMPLE_LIMIT,
                samples: data.samples,
              })}
            />
          )}
        </>
      )}
    </Panel>
  );
}
