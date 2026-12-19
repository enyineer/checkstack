import React from "react";
import { Plus } from "lucide-react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  StepTypePicker,
  Textarea,
  type StepTypeOption,
} from "@checkstack/ui";
import type { RequestStep } from "@checkstack/healthcheck-http-common";
import { importCurl } from "./curl.logic";
import { summarizeRequest } from "./step-model.logic";

const OPTIONS: ReadonlyArray<StepTypeOption> = [
  {
    id: "blank",
    label: "Blank request",
    category: "Request",
    icon: "Globe",
    description: "Start from an empty request and fill in the method, URL, headers and body.",
    keywords: ["http", "get", "post", "new"],
  },
  {
    id: "curl",
    label: "Paste cURL",
    category: "Request",
    icon: "Terminal",
    description:
      "Paste a curl command (for example from your browser's developer tools) and get the request filled in.",
    keywords: ["curl", "import", "copy as curl", "devtools"],
  },
];

/**
 * "Add step": a picker with a blank request and "Paste cURL", and the dialog
 * that turns a pasted command into a step (with what could not be imported).
 */
export const AddStep: React.FC<{
  steps: readonly RequestStep[];
  disabled: boolean;
  onAddBlank: () => void;
  onAddImported: (step: RequestStep) => void;
  /** Label of the button. */
  label?: string;
  variant?: "primary" | "secondary";
}> = ({ steps, disabled, onAddBlank, onAddImported, label = "Add step", variant = "secondary" }) => {
  const [pickerOpen, setPickerOpen] = React.useState(false);
  const [curlOpen, setCurlOpen] = React.useState(false);
  const [command, setCommand] = React.useState("");
  const parsed = command.trim() === "" ? undefined : importCurl({ command, steps });
  return (
    <>
      <Button type="button" variant={variant} disabled={disabled} onClick={() => setPickerOpen(true)}>
        <Plus className="mr-1.5 h-4 w-4" aria-hidden />
        {label}
      </Button>
      <StepTypePicker
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        title="Add a step"
        description="Each step sends one request. A later step can use values an earlier one extracted."
        tabs={[
          {
            id: "request",
            label: "Request",
            searchPlaceholder: "Search",
            emptyText: "Nothing matches.",
            options: OPTIONS,
          },
        ]}
        onPick={(option) => {
          if (option.id === "curl") {
            setCommand("");
            setCurlOpen(true);
          } else {
            onAddBlank();
          }
        }}
      />
      <Dialog open={curlOpen} onOpenChange={setCurlOpen}>
        <DialogContent className="max-w-xl bg-card">
          <DialogHeader>
            <DialogTitle>Paste a cURL command</DialogTitle>
            <DialogDescription>
              In your browser&apos;s developer tools, right-click a request and choose Copy as cURL, then paste it here.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            aria-label="cURL command"
            className="min-h-32 font-mono text-xs"
            spellCheck={false}
            placeholder={"curl -X POST https://api.example.com/login -H 'Content-Type: application/json' -d '{\"user\":\"monitor\"}'"}
            value={command}
            onChange={(event) => setCommand(event.target.value)}
            autoFocus
          />
          {parsed &&
            (parsed.ok ? (
              <div className="space-y-1 text-sm" role="status">
                <p>
                  Will add: <span className="font-mono">{summarizeRequest({ step: parsed.step })}</span>
                </p>
                {parsed.warnings.length > 0 && (
                  <ul className="list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">
                    {parsed.warnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                )}
              </div>
            ) : (
              <p className="text-sm text-destructive" role="alert">
                {parsed.error}
              </p>
            ))}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setCurlOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={!parsed?.ok}
              onClick={() => {
                if (parsed?.ok) {
                  onAddImported(parsed.step);
                  setCurlOpen(false);
                }
              }}
            >
              Add step
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};
