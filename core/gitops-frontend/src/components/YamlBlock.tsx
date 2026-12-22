import { Download } from "lucide-react";
import { Button, CodeBlock } from "@checkstack/ui";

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
  const download = () => {
    const url = URL.createObjectURL(new Blob([value], { type: "text/yaml" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName ?? "manifest.yaml";
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-1">
      {fileName !== undefined && (
        <div className="flex justify-end">
          <Button
            variant="ghost"
            size="sm"
            onClick={download}
            aria-label={`Download ${label}`}
          >
            <Download className="size-3.5" aria-hidden />
            Download
          </Button>
        </div>
      )}
      <CodeBlock code={value} ariaLabel={label} copyLabel={label} maxHeight="lg" />
    </div>
  );
}
