import { resolveText, type Text } from "@checkstack/common";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@checkstack/ui";
import {
  MissingAccessNotice,
  ResourceManagedBy,
} from "@checkstack/auth-frontend";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import {
  StreamSystemLinksEditor,
  type StreamSystemSuggestions,
} from "./StreamSystemLinksEditor";

export interface StreamSystemLinksSettingsCardProps {
  streamId: string;
  /** The stored system ids, `undefined` while loading. For the access notes. */
  savedSystemIds: string[] | undefined;
  /** The system ids on screen, not saved yet. */
  systemIds: string[];
  onSystemIdsChange: (systemIds: string[]) => void;
  /** Nothing can be changed now: loading, saving, or not allowed. */
  disabled: boolean;
  /** The caller may change the links; `false` also says who can. */
  canManage: boolean;
  /** Observed `service.name` values feeding the editor's suggestion chips. */
  suggestions?: StreamSystemSuggestions;
  /**
   * The caller holds the stream plugin's global manage rule (may link any
   * readable system); otherwise the picker offers only manageable systems.
   */
  allowAnyReadable?: boolean;
  /**
   * The stream's qualified resource type (e.g. `logstream.stream`). When set,
   * the card also shows who looks after the stream through its linked systems
   * ("via System X (Team Y, Responder)") and, for a viewer who cannot manage it,
   * why and who to ask.
   */
  accessResourceType?: string;
  /** Card title. Defaults to "Linked systems". */
  title?: Text;
  /** Card description copy (plugin-specific wording for what the links mean). */
  description: Text;
}

/**
 * The "Linked systems" card of a stream's Settings tab (logs, metrics and
 * traces). The stream page owns the draft and saves it with its one save bar.
 */
export function StreamSystemLinksSettingsCard({
  streamId,
  savedSystemIds,
  systemIds,
  onSystemIdsChange,
  disabled,
  canManage,
  suggestions,
  allowAnyReadable,
  accessResourceType,
  title = "Linked systems",
  description,
}: StreamSystemLinksSettingsCardProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{resolveText(title)}</CardTitle>
        <CardDescription>{resolveText(description)}</CardDescription>
      </CardHeader>
      <CardContent>
        <StreamSystemLinksEditor
          value={systemIds}
          onChange={onSystemIdsChange}
          disabled={disabled}
          suggestions={suggestions}
          allowAnyReadable={allowAnyReadable}
        />
        {accessResourceType && (
          <div className="mt-4 space-y-3 border-t border-border pt-4">
            {!canManage && (
              <MissingAccessNotice
                subject="this stream"
                action="edit"
                resourceType={accessResourceType}
                resourceId={streamId}
                inheritedFrom={{
                  parentType: catalogResourceTypes.system,
                  parentIds: savedSystemIds ?? [],
                  kind: "configuration",
                }}
              />
            )}
            <ResourceManagedBy
              resourceType={accessResourceType}
              resourceId={streamId}
              inheritedFrom={{
                parentType: catalogResourceTypes.system,
                parentIds: savedSystemIds ?? [],
                kind: "configuration",
              }}
            />
          </div>
        )}
      </CardContent>
    </Card>
  );
}
