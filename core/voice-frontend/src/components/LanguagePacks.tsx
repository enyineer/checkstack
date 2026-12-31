import React from "react";
import { Download } from "lucide-react";
import { countLabel } from "@checkstack/common";
import {
  baseLanguageName,
  needsLicenseAcknowledgement,
  type SpeechLibraryEntryStatus,
  type SpeechLibraryPack,
} from "@checkstack/voice-common";
import {
  ActionIcon,
  Badge,
  Button,
  FormError,
  FormRow,
  Input,
  Panel,
} from "@checkstack/ui";
import { downloadSize } from "./speech-format";

/** Where a chosen pack stands on the servers, in a few words. */
export function packState({
  pack,
}: {
  pack: SpeechLibraryPack;
}): { text: string; failed: boolean; ready?: boolean } | undefined {
  if (!pack.installed) return undefined;
  const failed = pack.servers.find((server) => server.state === "failed");
  if (failed) {
    return { text: failed.reason ?? "The download failed.", failed: true };
  }
  const running = pack.servers.find((server) => server.state === "installing");
  if (running) {
    return {
      text:
        running.progress === undefined
          ? "Downloading"
          : `Downloading, ${Math.round(running.progress * 100)}%`,
      failed: false,
    };
  }
  return pack.servers.length > 0 &&
    pack.servers.every((server) => server.state === "ready")
    ? { text: "Ready", failed: false, ready: true }
    : { text: "Waiting for a server", failed: false };
}

/** The packs a search finds: by the words of their name or a language's name or code. */
export function searchPacks({
  packs,
  search,
}: {
  packs: readonly SpeechLibraryPack[];
  search: string;
}): SpeechLibraryPack[] {
  const terms = search.toLowerCase().split(/\s+/).filter(Boolean);
  return packs.filter((pack) => {
    const words = [
      pack.label,
      ...pack.languages,
      ...pack.languages.map((tag) => baseLanguageName({ tag })),
    ]
      .join(" ")
      .toLowerCase();
    return terms.every((term) => words.includes(term));
  });
}

/**
 * The language packs of an entry that has them: any number can be added, each
 * is removed on its own. The ones the call flows need are offered with one
 * click.
 */
export function LanguagePacks({
  entry,
  canManage,
  busy,
  onAdd,
  onRemove,
}: {
  entry: SpeechLibraryEntryStatus;
  canManage: boolean;
  busy: boolean;
  onAdd: (args: { packIds: string[]; acknowledgeLicense: boolean }) => void;
  onRemove: (args: { pack: SpeechLibraryPack }) => void;
}): React.ReactElement {
  const [search, setSearch] = React.useState("");
  // Offered with its licenses in the details; only free-to-use licenses have packs today.
  const acknowledgeLicense = needsLicenseAcknowledgement({
    licenses: entry.meta.licenses,
  });
  const missing = entry.packs.filter(
    (pack) => pack.suggested && !pack.installed,
  );
  const found = searchPacks({ packs: entry.packs, search });
  const missingSize = downloadSize({
    bytes: missing.reduce((sum, pack) => sum + pack.sizeBytes, 0),
  });
  const searchId = `vc-pack-search-${entry.meta.id}`;
  return (
    <div className="space-y-3" data-testid={`packs-${entry.meta.id}`}>
      {missing.length > 0 && (
        <Panel surface="inset" className="space-y-2">
          <p className="text-sm">
            Needed for your call flows:{" "}
            {missing.map((pack) => pack.label).join("; ")}.
          </p>
          <Button
            disabled={!canManage || busy}
            data-testid={`add-suggested-${entry.meta.id}`}
            onClick={() =>
              onAdd({
                packIds: missing.map((pack) => pack.id),
                acknowledgeLicense,
              })
            }
          >
            <Download className="mr-1.5 size-4" aria-hidden />
            {`Install ${countLabel({ count: missing.length, singular: "language pack" })}${missingSize === undefined ? "" : ` (${missingSize})`}`}
          </Button>
        </Panel>
      )}
      <FormRow label="Search languages" htmlFor={searchId}>
        <Input
          id={searchId}
          value={search}
          placeholder="German, Hindi, ..."
          onChange={(event) => setSearch(event.target.value)}
        />
      </FormRow>
      <Panel surface="inset" padding="none">
        <ul
          className="max-h-80 divide-y divide-border overflow-y-auto"
          aria-label="Language packs"
        >
          {found.map((pack) => {
            const state = packState({ pack });
            return (
              <li
                key={pack.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3 text-sm"
                data-testid={`pack-${pack.id}`}
              >
                <div className="min-w-0 flex-1 basis-40 space-y-0.5">
                  <p className="font-medium [overflow-wrap:anywhere]">
                    {pack.label}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {downloadSize({ bytes: pack.sizeBytes })}
                  </p>
                  {state &&
                    !state.ready &&
                    (state.failed ? (
                      <FormError className="text-xs [overflow-wrap:anywhere]">
                        {state.text}
                      </FormError>
                    ) : (
                      <p
                        className="text-xs text-muted-foreground"
                        role="status"
                      >
                        {state.text}
                      </p>
                    ))}
                </div>
                {state?.ready && <Badge variant="outline">Installed</Badge>}
                {pack.installed ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!canManage || busy}
                    aria-label={`Uninstall ${pack.label}`}
                    onClick={() => onRemove({ pack })}
                  >
                    <ActionIcon kind="uninstall" />
                    Uninstall
                  </Button>
                ) : (
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!canManage || busy}
                    aria-label={`Install ${pack.label}`}
                    onClick={() =>
                      onAdd({ packIds: [pack.id], acknowledgeLicense })
                    }
                  >
                    <Download className="mr-1.5 size-4" aria-hidden />
                    Install
                  </Button>
                )}
              </li>
            );
          })}
          {found.length === 0 && (
            <li className="p-3 text-sm text-muted-foreground">
              No language pack matches your search.
            </li>
          )}
        </ul>
      </Panel>
    </div>
  );
}
