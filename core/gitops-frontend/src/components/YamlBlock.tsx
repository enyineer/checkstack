import { Copy, Download } from "lucide-react";
import { Button, useToast } from "@checkstack/ui";

export interface YamlBlockProps {
  /** The YAML (or JSON) text to show. */
  value: string;
  /** Names the block for screen readers and the copy toast, e.g. "System example". */
  label: string;
  /** When set, offers a download with this file name. */
  fileName?: string;
}

/** Read-only, copyable (and optionally downloadable) code block. */
export function YamlBlock({ value, label, fileName }: YamlBlockProps) {
  const toast = useToast();

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`${label} copied`);
    } catch {
      toast.error("Could not copy to the clipboard");
    }
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([value], { type: "text/yaml" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName ?? "manifest.yaml";
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="rounded-md border border-border bg-surface-inset">
      <div className="flex items-center justify-end gap-1 border-b border-border p-1">
        <Button variant="ghost" size="sm" onClick={copy} aria-label={`Copy ${label}`}>
          <Copy className="size-3.5" aria-hidden />
          Copy
        </Button>
        {fileName !== undefined && (
          <Button
            variant="ghost"
            size="sm"
            onClick={download}
            aria-label={`Download ${label}`}
          >
            <Download className="size-3.5" aria-hidden />
            Download
          </Button>
        )}
      </div>
      <pre
        tabIndex={0}
        aria-label={label}
        className="max-h-[28rem] overflow-auto p-3 font-mono text-sm text-foreground"
      >
        {value}
      </pre>
    </div>
  );
}
