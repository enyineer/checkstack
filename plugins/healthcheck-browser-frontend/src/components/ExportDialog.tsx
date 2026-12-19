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
} from "@checkstack/ui";
import { Copy, Download } from "lucide-react";
import { EXPORT_LIMITS_NOTE, type PreparedExport } from "../logic/export-recording.logic";

/** Download or copy the check as Chrome Recorder JSON, and say what was left out. */
export const ExportDialog: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  prepared: PreparedExport;
}> = ({ open, onOpenChange, prepared }) => {
  const [copied, setCopied] = React.useState(false);
  const download = () => {
    const url = URL.createObjectURL(new Blob([prepared.json], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = prepared.fileName;
    link.click();
    URL.revokeObjectURL(url);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(prepared.json);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="lg" data-testid="export-dialog">
        <DialogHeader>
          <DialogTitle>Export as a Chrome recording</DialogTitle>
          <DialogDescription>
            Open the file in Chrome (DevTools, Recorder, Import) to replay or re-record this flow.
          </DialogDescription>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">{EXPORT_LIMITS_NOTE}</p>
        {prepared.warnings.length > 0 && (
          <div className="space-y-1">
            <h4 className="text-sm font-medium">Left out</h4>
            <ul className="list-disc space-y-0.5 pl-5 text-sm" data-testid="export-warnings">
              {prepared.warnings.map((warning, index) => (
                <li key={index}>{warning.message}</li>
              ))}
            </ul>
          </div>
        )}
        <Textarea
          aria-label="Chrome Recorder JSON"
          readOnly
          rows={8}
          value={prepared.json}
          className="font-mono text-xs"
        />
        <DialogFooter>
          <Button variant="secondary" onClick={() => void copy()}>
            <Copy className="mr-2 h-4 w-4" aria-hidden />
            {copied ? "Copied" : "Copy JSON"}
          </Button>
          <Button onClick={download}>
            <Download className="mr-2 h-4 w-4" aria-hidden />
            Download {prepared.fileName}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
