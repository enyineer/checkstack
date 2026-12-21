import React from "react";
import { Download } from "lucide-react";
import { Button, EmptyState, SettingsSection } from "@checkstack/ui";
import type {
  OfflineArtifact,
  OfflineBundleExport,
} from "@checkstack/outbound-proxy-common";
import { downloadTextFile, formatFileSize } from "../outbound-network.logic";

/**
 * The offline bundle: the pinned files the platform's features download, as a
 * manifest and a script an admin runs on an internet-connected machine to
 * fetch and verify them before putting them on the mirror.
 */
export function OfflineSection({
  artifacts,
  exportBundle,
}: {
  artifacts: readonly OfflineArtifact[];
  exportBundle: () => Promise<OfflineBundleExport>;
}): React.ReactElement {
  const run = async (kind: "manifest" | "script") => {
    const bundle = await exportBundle();
    if (kind === "manifest") {
      downloadTextFile({
        filename: "checkstack-offline-bundle.json",
        text: bundle.manifest,
        type: "application/json",
      });
    } else {
      downloadTextFile({
        filename: "fetch-checkstack-bundle.sh",
        text: bundle.script,
        type: "text/x-shellscript",
      });
    }
  };
  return (
    <SettingsSection
      id="offline"
      title="Offline bundle"
      description="For installs that cannot reach the internet: export the files features download, fetch and verify them elsewhere, and put them on your mirror."
      actions={
        <>
          <Button
            variant="secondary"
            disabled={artifacts.length === 0}
            onClick={() => void run("manifest")}
          >
            <Download className="mr-1 h-4 w-4" aria-hidden />
            Manifest (JSON)
          </Button>
          <Button
            variant="secondary"
            disabled={artifacts.length === 0}
            onClick={() => void run("script")}
          >
            <Download className="mr-1 h-4 w-4" aria-hidden />
            Download script
          </Button>
        </>
      }
    >
      {artifacts.length === 0 ? (
        <EmptyState
          title="No pinned downloads yet"
          description="Features that download files (for example speech engines and models) list them here with their SHA-256 and license."
        />
      ) : (
        <ul className="space-y-2">
          {artifacts.map((artifact) => (
            <li
              key={`${artifact.owner}/${artifact.id}`}
              className="rounded-md border border-border bg-card p-3 text-sm"
            >
              <p className="font-medium">
                {artifact.title ?? artifact.filename}{" "}
                <span className="font-normal text-muted-foreground">
                  ({artifact.ownerLabel ?? "Built-in feature"}, {artifact.license},{" "}
                  {formatFileSize({ bytes: artifact.size })})
                </span>
              </p>
              <details className="text-xs text-muted-foreground">
                <summary className="w-fit cursor-pointer select-none hover:text-foreground">
                  Source and checksum
                </summary>
                <p className="mt-1 break-all font-mono">{artifact.url}</p>
                {artifact.effectiveUrl !== artifact.url && (
                  <p className="break-all font-mono">
                    Mirror path: {artifact.effectiveUrl}
                  </p>
                )}
                <p className="break-all font-mono">sha256 {artifact.sha256}</p>
              </details>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-sm text-muted-foreground">
        The script needs curl and sha256sum (or shasum) and verifies every file.
        The Script packages registry (npm) is configured in its own settings;
        set it to your internal registry there.
      </p>
    </SettingsSection>
  );
}
