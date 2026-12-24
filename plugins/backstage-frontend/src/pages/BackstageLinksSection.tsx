import React, { useState } from "react";
import { entityDisplayName } from "./entity-display";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  BackstageApi,
  BACKSTAGE_REJECTED_TAB_LABEL,
  BACKSTAGE_REJECT_LINK_LABEL,
  isAllowedLinkSourceUrl,
  suggestionReasonLabel,
  type EntityLinkClaim,
  type SuggestedEntityLink,
} from "@checkstack/backstage-common";
import {
  Badge,
  Button,
  EmptyState,
  linkClass,
  QueryBoundary,
  SegmentedControl,
  SettingsSection,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@checkstack/ui";

/**
 * The Links tab of Settings > Organization > Backstage: the link review. A system manager
 * sees the components that claim their systems (annotation), the suggestions,
 * and the ignored list, and can reject / restore / accept a link. Scoped to the
 * systems the caller can read.
 */

type Tab = "claims" | "suggestions" | "ignored";

const TAB_OPTIONS = [
  { value: "claims", label: "Claimed by annotation" },
  { value: "suggestions", label: "Suggested" },
  { value: "ignored", label: BACKSTAGE_REJECTED_TAB_LABEL },
] as const;

export function BackstageLinksSection(): React.ReactElement {
  const client = usePluginClient(BackstageApi);
  const review = client.listLinkReview.useGatedQuery({});
  const [tab, setTab] = useState<Tab>("claims");

  const reject = client.rejectEntityLink.useMutation({
    toast: { ok: "Link rejected.", fail: "Could not reject the link" },
  });
  const restore = client.restoreEntityLink.useMutation({
    toast: { ok: "Link restored.", fail: "Could not restore the link" },
  });
  const accept = client.acceptSuggestedLink.useMutation({
    toast: { ok: "Link accepted.", fail: "Could not accept the link" },
  });

  return (
      <SettingsSection
        id="links"
        title="Links"
        description="Component-to-system links, scoped to the systems you can read. Suggestions are never applied automatically."
        actions={
          <SegmentedControl
            options={TAB_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
            value={tab}
            onValueChange={(value) => setTab(value as Tab)}
            ariaLabel="Link category"
            size="sm"
          />
        }
      >
        <QueryBoundary query={review} resource="the link review">
          {(data) => (
            <ReviewBody
              tab={tab}
              claims={data.claims}
              suggestions={data.suggestions}
              ignored={data.ignored}
              busy={reject.isPending || restore.isPending || accept.isPending}
              onReject={(claim) =>
                reject.mutate({ entityRef: claim.entityRef, systemId: claim.systemId })
              }
              onRestore={(claim) =>
                restore.mutate({ entityRef: claim.entityRef, systemId: claim.systemId })
              }
              onAccept={(suggestion) =>
                accept.mutate({
                  entityRef: suggestion.entityRef,
                  systemId: suggestion.systemId,
                  location: "review:accepted",
                })
              }
            />
          )}
        </QueryBoundary>
      </SettingsSection>
  );
}

function ReviewBody({
  tab,
  claims,
  suggestions,
  ignored,
  busy,
  onReject,
  onRestore,
  onAccept,
}: {
  tab: Tab;
  claims: readonly EntityLinkClaim[];
  suggestions: readonly SuggestedEntityLink[];
  ignored: readonly EntityLinkClaim[];
  busy: boolean;
  onReject: (claim: EntityLinkClaim) => void;
  onRestore: (claim: EntityLinkClaim) => void;
  onAccept: (suggestion: SuggestedEntityLink) => void;
}): React.ReactElement {
  if (tab === "claims") {
    if (claims.length === 0) {
      return (
        <EmptyState
          title="No claims"
          description="No component claims a system you can read by annotation."
        />
      );
    }
    return (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Component</TableHead>
            <TableHead>Checkstack system</TableHead>
            <TableHead>Why</TableHead>
            <TableHead><span className="sr-only">Actions</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {claims.map((claim) => (
            <TableRow key={`${claim.entityRef}-${claim.systemId}`}>
              <TableCell className="text-sm" title={claim.entityRef}>{entityDisplayName({ entityRef: claim.entityRef })}</TableCell>
              <TableCell>{claim.systemName}</TableCell>
              <TableCell className="text-muted-foreground">
                {claim.sourceUrl && isAllowedLinkSourceUrl({ url: claim.sourceUrl }) ? (
                  <a
                    href={claim.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className={linkClass}
                  >
                    {claim.location}
                  </a>
                ) : (
                  claim.location
                )}
              </TableCell>
              <TableCell className="text-right">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={busy}
                  onClick={() => onReject(claim)}
                >
                  {BACKSTAGE_REJECT_LINK_LABEL}
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    );
  }

  if (tab === "suggestions") {
    if (suggestions.length === 0) {
      return (
        <EmptyState
          title="No suggestions"
          description="No readable system matches a component's name."
        />
      );
    }
    return (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Component</TableHead>
            <TableHead>Checkstack system</TableHead>
            <TableHead>Why</TableHead>
            <TableHead><span className="sr-only">Actions</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {suggestions.map((suggestion) => (
            <TableRow key={`${suggestion.entityRef}-${suggestion.systemId}`}>
              <TableCell className="text-sm" title={suggestion.entityRef}>{entityDisplayName({ entityRef: suggestion.entityRef })}</TableCell>
              <TableCell>{suggestion.systemName}</TableCell>
              <TableCell>
                <Badge variant="secondary">{suggestionReasonLabel({ reason: suggestion.reason })}</Badge>
              </TableCell>
              <TableCell className="text-right">
                <Button size="sm" disabled={busy} onClick={() => onAccept(suggestion)}>
                  Link
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    );
  }

  if (ignored.length === 0) {
    return (
      <EmptyState title="Nothing rejected" description="No link has been rejected." />
    );
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Component</TableHead>
          <TableHead>Checkstack system</TableHead>
          <TableHead>Rejected by</TableHead>
          <TableHead><span className="sr-only">Actions</span></TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {ignored.map((claim) => (
          <TableRow key={`${claim.entityRef}-${claim.systemId}`}>
            <TableCell className="text-sm" title={claim.entityRef}>{entityDisplayName({ entityRef: claim.entityRef })}</TableCell>
            <TableCell>{claim.systemName}</TableCell>
            <TableCell className="text-muted-foreground">
              {claim.ignoredBy ?? "unknown"}
            </TableCell>
            <TableCell className="text-right">
              <Button
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={() => onRestore(claim)}
              >
                Restore
              </Button>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
