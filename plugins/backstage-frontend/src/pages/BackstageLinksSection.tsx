import React, { useState } from "react";
import { Check, RotateCcw, X } from "lucide-react";
import { usePluginClient } from "@checkstack/frontend-api";
import {
  BackstageApi,
  BACKSTAGE_REJECTED_TAB_LABEL,
  BACKSTAGE_REJECT_LINK_LABEL,
  isAllowedLinkSourceUrl,
  suggestionReasonLabel,
  type EntityLinkClaim,
  type LinkReview,
  type SuggestedEntityLink,
} from "@checkstack/backstage-common";
import {
  Badge,
  DataTable,
  EmptyState,
  standaloneLinkClass,
  QueryBoundary,
  SettingsSection,
  type ListColumns,
  type ListView,
} from "@checkstack/ui";

import { NoBackstageProvider } from "../components/NoBackstageProvider";
import { entityDisplayName } from "./entity-display";

/**
 * The Links tab of Settings > Organization > Backstage: the link review. A system manager
 * sees the components that claim their systems (annotation), the suggestions,
 * and the rejected list, and can reject / restore / accept a link. Scoped to the
 * systems the caller can read.
 */

type Tab = "claims" | "suggestions" | "ignored";
type LinkRow = EntityLinkClaim | SuggestedEntityLink;

const NOUN = { singular: "link", plural: "links" };
const rowId = ({ entityRef, systemId }: LinkRow) => `${entityRef}-${systemId}`;

/** The component and its system: the same two columns in all three lists. */
const nameColumn = {
  nameOf: "Component",
  text: ({ entityRef }: LinkRow) => entityDisplayName({ entityRef }),
  searchValue: ({ entityRef }: LinkRow) => entityRef,
};
const systemColumn = {
  id: "system",
  header: "Checkstack system",
  priority: "high" as const,
  card: true,
  width: "12rem" as const,
  searchValue: ({ systemName }: LinkRow) => systemName,
  sortValue: ({ systemName }: LinkRow) => systemName,
  cell: ({ systemName }: LinkRow) => systemName,
};

export function BackstageLinksSection(): React.ReactElement {
  const client = usePluginClient(BackstageApi);
  const review = client.listLinkReview.useGatedQuery({});
  return (
    <SettingsSection
      id="links"
      title="Links"
      description="Backstage components linked to the systems you can see. A suggestion only counts once you accept it."
    >
      <QueryBoundary query={review} resource="the links">
        {(data) => <Review client={client} review={data} />}
      </QueryBoundary>
    </SettingsSection>
  );
}

function Review({
  client,
  review: { claims, suggestions, ignored },
}: {
  client: ReturnType<typeof usePluginClient<typeof BackstageApi>>;
  review: LinkReview;
}): React.ReactElement {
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
  const busy = reject.isPending || restore.isPending || accept.isPending;

  if (claims.length + suggestions.length + ignored.length === 0) {
    return (
      <NoBackstageProvider
        embedded
        title="No links yet"
        description="No Backstage component is linked to a system you can see. Links come from the Backstage import and from the checkstack.dev annotations of your components."
      />
    );
  }

  const view: ListView<Tab> = {
    ariaLabel: "Which links to show",
    value: tab,
    onValueChange: setTab,
    options: [
      { value: "claims", label: "Linked", count: claims.length },
      { value: "suggestions", label: "Suggested", count: suggestions.length },
      { value: "ignored", label: BACKSTAGE_REJECTED_TAB_LABEL, count: ignored.length },
    ],
  };

  if (tab === "claims") {
    const columns: ListColumns<EntityLinkClaim> = {
      name: nameColumn,
      facts: [
        systemColumn,
        {
          id: "source",
          header: "Linked by",
          priority: "medium",
          card: true,
          width: "16rem",
          cell: ({ location, sourceUrl }) =>
            sourceUrl && isAllowedLinkSourceUrl({ url: sourceUrl }) ? (
              <a href={sourceUrl} target="_blank" rel="noreferrer" className={standaloneLinkClass}>
                {location}
              </a>
            ) : (
              <span className="text-muted-foreground">{location}</span>
            ),
        },
      ],
      actions: ({ entityRef, systemId }) => ({
        primary: {
          label: BACKSTAGE_REJECT_LINK_LABEL,
          icon: X,
          tone: "danger",
          ...(busy ? { disabledReason: "Another change is being saved." } : {}),
          onClick: () => reject.mutate({ entityRef, systemId }),
        },
      }),
    };
    return (
      <DataTable
        surface={false}
        noun={NOUN}
        data={claims}
        columns={columns}
        getRowId={rowId}
        view={view}
        emptyState={
          <EmptyState
            embedded
            title="No linked components"
            description="No Backstage component is linked to a system you can see."
          />
        }
      />
    );
  }

  if (tab === "suggestions") {
    const columns: ListColumns<SuggestedEntityLink> = {
      name: nameColumn,
      facts: [
        systemColumn,
        {
          id: "reason",
          header: "Why",
          priority: "medium",
          card: true,
          width: "10rem",
          cell: ({ reason }) => <Badge variant="secondary">{suggestionReasonLabel({ reason })}</Badge>,
        },
      ],
      actions: ({ entityRef, systemId }) => ({
        primary: {
          label: "Accept link",
          icon: Check,
          tone: "success",
          ...(busy ? { disabledReason: "Another change is being saved." } : {}),
          onClick: () => accept.mutate({ entityRef, systemId, location: "review:accepted" }),
        },
      }),
    };
    return (
      <DataTable
        surface={false}
        noun={NOUN}
        data={suggestions}
        columns={columns}
        getRowId={rowId}
        view={view}
        emptyState={
          <EmptyState
            embedded
            title="No suggestions"
            description="Checkstack suggests a link when a component and a system have a similar name."
          />
        }
      />
    );
  }

  const columns: ListColumns<EntityLinkClaim> = {
    name: nameColumn,
    facts: [
      systemColumn,
      {
        id: "rejectedBy",
        header: "Rejected by",
        priority: "medium",
        card: true,
        width: "12rem",
        cell: (claim) => <span className="text-muted-foreground">{rejectedBy(claim)}</span>,
      },
    ],
    actions: ({ entityRef, systemId }) => ({
      primary: {
        label: "Restore link",
        icon: RotateCcw,
        ...(busy ? { disabledReason: "Another change is being saved." } : {}),
        onClick: () => restore.mutate({ entityRef, systemId }),
      },
    }),
  };
  return (
    <DataTable
      surface={false}
      noun={NOUN}
      data={ignored}
      columns={columns}
      getRowId={rowId}
      view={view}
      emptyState={
        <EmptyState embedded title="Nothing rejected" description="Rejected links are listed here, and you can restore them." />
      }
    />
  );
}

/** Who rejected a link, by name. An id says nothing to the reader. */
function rejectedBy({ ignoredBy, ignoredByName }: EntityLinkClaim): string {
  if (ignoredByName) return ignoredByName;
  return ignoredBy?.startsWith("service:") ? "An application" : "A deleted account";
}
