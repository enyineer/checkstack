import React from "react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Textarea,
  cn,
} from "@checkstack/ui";
import { ClipboardPaste, FileUp, PencilLine } from "lucide-react";
import { MAX_RECORDING_BYTES } from "../logic/import-review.logic";

/**
 * Two small pictures: a recorded browser window turning into a list of steps.
 * Static (no animation), drawn in the text colour so it follows the theme.
 */
const Illustration: React.FC = () => (
  <svg viewBox="0 0 200 96" className="h-24 w-auto shrink-0 text-muted-foreground" aria-hidden focusable="false">
    <rect x="4" y="8" width="84" height="64" rx="6" fill="none" stroke="currentColor" strokeWidth="2" />
    <path d="M4 22h84" stroke="currentColor" strokeWidth="2" />
    <circle cx="14" cy="15" r="3" style={{ fill: "hsl(var(--status-down))" }} />
    <rect x="16" y="34" width="40" height="6" rx="3" fill="currentColor" fillOpacity="0.3" />
    <rect x="16" y="46" width="56" height="10" rx="5" fill="currentColor" fillOpacity="0.8" />
    <path d="M96 40h24M114 33l8 7-8 7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <rect x="132" y="12" width="64" height="16" rx="4" fill="none" stroke="currentColor" strokeWidth="2" />
    <rect x="132" y="36" width="64" height="16" rx="4" fill="none" stroke="currentColor" strokeWidth="2" />
    <rect x="132" y="60" width="64" height="16" rx="4" fill="none" stroke="currentColor" strokeWidth="2" />
    <circle cx="142" cy="20" r="3" style={{ fill: "hsl(var(--status-up))" }} />
    <circle cx="142" cy="44" r="3" style={{ fill: "hsl(var(--status-up))" }} />
    <circle cx="142" cy="68" r="3" style={{ fill: "hsl(var(--status-up))" }} />
  </svg>
);

const HOW_TO = [
  "Open your site in Chrome, press F12 and open the Recorder panel (under More tools if you do not see it).",
  "Click Create a new recording, then click through the flow you want to monitor.",
  "End the recording, choose Export, then JSON, and drop the file here or paste its text.",
] as const;

/**
 * The first thing a browser check shows: how to bring a flow in. Users record
 * in their own Chrome (DevTools Recorder), then drop or paste the exported JSON
 * here; the review step cleans it up. Building from scratch stays one click away.
 */
export const RecordingOnramp: React.FC<{
  /** Called with the text of a dropped file or a pasted recording. */
  onRecording: (text: string) => void;
  /** Omit where "start from scratch" makes no sense (importing into existing steps). */
  onStartFromScratch?: () => void;
  /** Why the last import failed. */
  error?: string;
  disabled?: boolean;
}> = ({ onRecording, onStartFromScratch, error, disabled }) => {
  const [dragging, setDragging] = React.useState(false);
  const [pasteOpen, setPasteOpen] = React.useState(false);
  const [pasted, setPasted] = React.useState("");
  const [readError, setReadError] = React.useState<string>();
  const fileInput = React.useRef<HTMLInputElement>(null);

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_RECORDING_BYTES) {
      setReadError("This file is larger than 2 MB, which is far more than a recording needs.");
      return;
    }
    setReadError(undefined);
    onRecording(await file.text());
  };

  const message = readError ?? error;
  return (
    <div className="space-y-4 rounded-lg border border-border bg-card p-4" data-testid="recording-onramp">
      <div className="flex flex-wrap items-center gap-4">
        <Illustration />
        <div className="min-w-[14rem] flex-1 space-y-1">
          <h3 className="text-base font-semibold">Record the flow in Chrome, then bring it here</h3>
          <p className="text-sm text-muted-foreground">
            You click through your site once. Checkstack turns the recording into steps you can read and edit, and
            keeps every way Chrome found to locate each element.
          </p>
        </div>
      </div>
      <ol className="grid gap-2 text-sm sm:grid-cols-3">
        {HOW_TO.map((text, index) => (
          <li key={text} className="flex gap-2 rounded-md border border-border bg-surface p-2">
            <span
              aria-hidden
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-primary text-xs font-semibold text-primary-foreground"
            >
              {index + 1}
            </span>
            <span>{text}</span>
          </li>
        ))}
      </ol>
      <div
        role="button"
        tabIndex={0}
        aria-disabled={disabled}
        data-testid="recording-dropzone"
        onDragOver={(event) => {
          if (disabled) return;
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          if (!disabled) void readFile(event.dataTransfer.files[0]);
        }}
        onPaste={(event) => {
          const text = event.clipboardData.getData("text");
          if (text && !disabled) {
            event.preventDefault();
            onRecording(text);
          }
        }}
        onKeyDown={(event) => {
          if ((event.key === "Enter" || event.key === " ") && !disabled) {
            event.preventDefault();
            fileInput.current?.click();
          }
        }}
        className={cn(
          "flex min-h-28 flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 py-6 text-center text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          dragging ? "border-primary bg-surface-inset" : "border-border-strong bg-surface",
        )}
      >
        <FileUp className="h-6 w-6 text-muted-foreground" aria-hidden />
        <p className="font-medium">Drop the exported .json file here</p>
        <p className="text-xs text-muted-foreground">or click here and press Ctrl+V (Cmd+V on a Mac) to paste it</p>
      </div>
      <input
        ref={fileInput}
        type="file"
        accept="application/json,.json"
        // Opened by the "Choose a file" button and the drop zone: never a control of its own.
        hidden
        data-testid="recording-file"
        onChange={(event) => {
          void readFile(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      {message && (
        <p className="text-sm text-status-down-text" role="alert">
          {message}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button disabled={disabled} onClick={() => fileInput.current?.click()}>
          <FileUp className="mr-2 h-4 w-4" aria-hidden />
          Choose a file
        </Button>
        <Button variant="secondary" disabled={disabled} onClick={() => setPasteOpen(true)}>
          <ClipboardPaste className="mr-2 h-4 w-4" aria-hidden />
          Paste recording
        </Button>
        {onStartFromScratch && (
          <Button variant="ghost" disabled={disabled} onClick={onStartFromScratch}>
            <PencilLine className="mr-2 h-4 w-4" aria-hidden />
            Start from scratch
          </Button>
        )}
      </div>
      <Dialog open={pasteOpen} onOpenChange={setPasteOpen}>
        <DialogContent size="lg">
          <DialogHeader>
            <DialogTitle>Paste a recording</DialogTitle>
            <DialogDescription>Paste the JSON you exported from the Chrome DevTools Recorder.</DialogDescription>
          </DialogHeader>
          <Textarea
            aria-label="Recording JSON"
            value={pasted}
            rows={10}
            spellCheck={false}
            className="font-mono text-xs"
            placeholder='{ "title": "My flow", "steps": [ ... ] }'
            onChange={(event) => setPasted(event.target.value)}
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPasteOpen(false)}>
              Cancel
            </Button>
            <Button
              disabled={pasted.trim().length === 0}
              onClick={() => {
                setPasteOpen(false);
                onRecording(pasted);
                setPasted("");
              }}
            >
              Import
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
