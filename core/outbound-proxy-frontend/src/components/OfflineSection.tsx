import React, { useMemo } from "react";
import { Download } from "lucide-react";
import {
  Button,
  EmptyState,
  SettingsSection,
  Disclosure,
  FactList,
  Panel,
} from "@checkstack/ui";
import type {
  OfflineArtifact,
  OfflineBundleExport,
} from "@checkstack/outbound-proxy-common";
import {
  downloadTextFile,
  offlineFileText,
  offlineGroups,
  offlineGroupSummary,
} from "../outbound-network.logic";

/** One file: its name in words, with where it comes from behind "Details". */
function OfflineFile({
  artifact,
}: {
  artifact: OfflineArtifact;
}): React.ReactElement {
  return (
    <li className="py-2 text-sm">
      <p className="break-words">
        {artifact.title}{" "}
        <span className="text-muted-foreground">
          ({offlineFileText({ artifact })})
        </span>
      </p>
      <Disclosure label="Details" className="text-xs text-muted-foreground">
        <FactList
          className="mt-1"
          labelWidth="7rem"
          facts={[
            { label: "Address", value: <Code text={artifact.url} /> },
            ...(artifact.effectiveUrl === artifact.url
              ? []
              : [
                  {
                    label: "On your mirror",
                    value: <Code text={artifact.effectiveUrl} />,
                  },
                ]),
            { label: "SHA-256", value: <Code text={artifact.sha256} /> },
          ]}
        />
      </Disclosure>
    </li>
  );
}

function Code({ text }: { text: string }): React.ReactElement {
  return (
    <span className="[overflow-wrap:anywhere] font-mono text-xs">{text}</span>
  );
}

/**
 * The offline bundle: the files features download, grouped by what they belong
 * to ("Kokoro"), as a list and a script an admin runs on an internet-connected
 * machine to fetch and verify them before putting them on the mirror.
 */
export function OfflineSection({
  artifacts,
  exportBundle,
}: {
  artifacts: readonly OfflineArtifact[];
  exportBundle: () => Promise<OfflineBundleExport>;
}): React.ReactElement {
  const groups = useMemo(() => offlineGroups({ artifacts }), [artifacts]);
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
      description="For servers without internet access: export the list of files Checkstack downloads, fetch and check them elsewhere, and put them on your mirror."
      actions={
        <>
          <Button
            variant="secondary"
            disabled={artifacts.length === 0}
            onClick={() => void run("manifest")}
          >
            <Download className="mr-1 h-4 w-4" aria-hidden />
            File list (JSON)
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
      {groups.length === 0 ? (
        <EmptyState
          title="No downloads yet"
          description="Features that download files, such as speech for voice calls, list them here."
        />
      ) : (
        <ul className="space-y-2">
          {groups.map((group) => (
            <Panel as="li" key={group.key} className="text-sm">
              <Disclosure
                label={<span className="font-medium">{group.title}</span>}
                summary={offlineGroupSummary({ files: group.files })}
              >
                <ul className="mt-2 divide-y divide-border">
                  {group.files.map((artifact) => (
                    <OfflineFile
                      key={`${artifact.owner}/${artifact.id}`}
                      artifact={artifact}
                    />
                  ))}
                </ul>
              </Disclosure>
            </Panel>
          ))}
        </ul>
      )}
      <p className="mt-3 text-sm text-muted-foreground">
        The script needs curl and sha256sum (or shasum) and checks every file.
        Packages for scripts come from the npm registry set in the Script
        packages settings.
      </p>
    </SettingsSection>
  );
}
