import {
  exportChromeRecording,
  viewportOfDevice,
  type BrowserStep,
  type ImportWarning,
} from "@checkstack/healthcheck-browser-common";

/** What a Chrome Recorder file cannot hold, said before the user downloads it. */
export const EXPORT_LIMITS_NOTE =
  "Chrome's Recorder cannot express checks, saved values, screenshots, scripts or secrets. Those steps are left out and listed below. Fallback locators are kept as alternative selectors.";

export interface PreparedExport {
  json: string;
  fileName: string;
  warnings: ImportWarning[];
  exportedSteps: number;
}

function fileNameFor({ title }: { title: string }): string {
  const slug = title
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .split("-")
    .filter((part) => part.length > 0)
    .join("-")
    .slice(0, 60);
  return `${slug.length > 0 ? slug : "browser-check"}.json`;
}

/** The JSON text and file name of an export, with the steps that could not be exported. */
export function prepareExport({
  steps,
  title,
  device,
}: {
  steps: readonly BrowserStep[];
  title: string;
  /** The check's device preset; becomes the recording's `setViewport`. */
  device?: unknown;
}): PreparedExport {
  const size = viewportOfDevice({ device });
  const result = exportChromeRecording({
    steps,
    title,
    ...(size ? { viewport: size } : {}),
  });
  return {
    json: JSON.stringify(result.recording, null, 2),
    fileName: fileNameFor({ title }),
    warnings: result.warnings,
    exportedSteps: result.recording.steps.length,
  };
}
