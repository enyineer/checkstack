import React, { useState } from "react";
import { countLabel, userFacingErrorText } from "@checkstack/common";
import { readyData, usePluginClient } from "@checkstack/frontend-api";
import { AuthApi } from "@checkstack/auth-common";
import {
  BACKSTAGE_DIRECTORY_KEY_OPTIONS,
  BACKSTAGE_SAME_IDP_SUBJECT_KEYS,
  defaultBackstageKeyForMethod,
  type BackstageIdentityMatchMethod,
  type CheckstackAccount,
  type IdentityMappingPreview,
} from "@checkstack/backstage-common";
import {
  Badge,
  Button,
  DataTable,
  FormGrid,
  FormGridAction,
  FormRow,
  OptionCard,
  OptionCardGroup,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  useConfirm,
  useInitOnceForKey,
  type ListColumns,
} from "@checkstack/ui";

import { directoryKeyLabel, entityDisplayName } from "../pages/entity-display";
import { chipToneClass } from "../pages/setup-chips";
import type { BackstageClient } from "./ImportPreview";
import { StatusLine, type SectionStatus } from "./StatusLine";

const METHOD_CARDS: Array<{
  id: BackstageIdentityMatchMethod | "connect";
  title: string;
  description: string;
}> = [
  {
    id: "connect",
    title: "Connect button",
    description: "Each person links their own account. Always on.",
  },
  {
    id: "same-idp",
    title: "Same SSO",
    description: "Matches by the user id of a sign-in provider that both use.",
  },
  {
    id: "directory",
    title: "Directory key",
    description: "For LDAP and other providers.",
  },
];

/** A count chip whose tone follows the value: zero is neutral, never a warning. */
function CountChip({
  count,
  label,
  tone,
}: {
  count: number;
  label: string;
  tone: "ok" | "warn" | "neutral";
}): React.ReactElement {
  return (
    <Badge variant="outline" className={chipToneClass({ count, tone })}>
      {label}
    </Badge>
  );
}

/** The inputs one preview was made with. */
interface MatchInput {
  method: BackstageIdentityMatchMethod;
  backstageKey: string;
  checkstackProvider: string;
}

/**
 * Match Backstage people to Checkstack accounts: preview, check who gets which
 * account, link. Mount it with the provider as `key`.
 */
export function IdentityMatching({
  client,
  providerId,
}: {
  client: BackstageClient;
  providerId: string;
}): React.ReactElement {
  const authClient = usePluginClient(AuthApi);
  const strategies = authClient.getEnabledStrategies.useGatedQuery({});
  const strategyList = readyData(strategies) ?? [];
  const confirm = useConfirm();
  const [input, setInput] = useState<MatchInput>({
    method: "directory",
    backstageKey: defaultBackstageKeyForMethod({ method: "directory" }),
    checkstackProvider: "",
  });
  const [made, setMade] = useState<{ input: MatchInput; preview: IdentityMappingPreview } | null>(
    null,
  );
  const [status, setStatus] = useState<SectionStatus>(null);
  const runPreview = client.previewIdentityMapping.useMutation();
  const confirmMatches = client.confirmIdentityMapping.useMutation();
  const busy = runPreview.isPending || confirmMatches.isPending;

  // Any changed input makes the preview on the screen the answer to another
  // question. Comparing (instead of clearing) also covers a preview that
  // arrives after the change.
  const shown = made !== null && made.input === input ? made : null;
  const change = (part: Partial<MatchInput>) => {
    setInput((current) => ({ ...current, ...part }));
    setStatus(null);
  };

  // Start with a real sign-in provider once the list loads. Seeded once per
  // first provider id, so a background refetch never resets the choice.
  useInitOnceForKey({
    value: strategyList[0],
    key: strategyList[0]?.id,
    onInit: (first) => {
      setInput((current) =>
        strategyList.some((strategy) => strategy.id === current.checkstackProvider)
          ? current
          : { ...current, checkstackProvider: first.id },
      );
    },
  });

  const keyOptions =
    input.method === "same-idp" ? BACKSTAGE_SAME_IDP_SUBJECT_KEYS : BACKSTAGE_DIRECTORY_KEY_OPTIONS;

  const previewMatches = async () => {
    setStatus(null);
    try {
      const preview = await runPreview.mutateAsync({ providerId, ...input });
      setMade({ input, preview });
    } catch (error) {
      setStatus({
        kind: "error",
        text: `Could not preview the matches. ${userFacingErrorText({ error })}`,
      });
    }
  };
  const link = async ({ input: from, preview }: NonNullable<typeof made>) => {
    const { matched } = preview;
    const ok = await confirm.confirmAction({
      action: "link",
      type: matched.length === 1 ? "account" : "accounts",
      name: countLabel({ count: matched.length, singular: "account" }),
      effect:
        "Checkstack then treats each Backstage user as the account next to their name, for example for their notifications. The links are marked as made by an admin.",
    });
    if (!ok) return;
    setStatus(null);
    try {
      const result = await confirmMatches.mutateAsync({
        providerId,
        ...from,
        matches: matched.map(({ userRef, userId, key }) => ({ userRef, userId, key })),
      });
      const linked = `${countLabel({ count: result.confirmed, singular: "account" })} linked.`;
      setMade(null);
      setStatus({
        kind: "ok",
        text:
          result.skipped === 0
            ? linked
            : `${linked} ${result.skipped} skipped, because they are linked already or no longer match.`,
      });
    } catch (error) {
      setStatus({
        kind: "error",
        text: `Could not link the accounts. ${userFacingErrorText({ error })}`,
      });
    }
  };

  return (
    <div className="space-y-4">
      <OptionCardGroup
        ariaLabel="How to match people"
        columns={3}
        value={input.method}
        onValueChange={(next) => {
          const method = next as BackstageIdentityMatchMethod;
          change({ method, backstageKey: defaultBackstageKeyForMethod({ method }) });
        }}
      >
        {METHOD_CARDS.map((card) => (
          <OptionCard
            key={card.id}
            value={card.id}
            title={card.title}
            description={card.description}
            disabled={card.id === "connect"}
          />
        ))}
      </OptionCardGroup>
      <FormGrid className="sm:grid-cols-[1fr_auto_1fr]">
        <FormRow label="Field of the Backstage user" htmlFor="bs-user-entity-key">
          <Select value={input.backstageKey} onValueChange={(backstageKey) => change({ backstageKey })}>
            <SelectTrigger id="bs-user-entity-key">
              <SelectValue placeholder="Choose a field" />
            </SelectTrigger>
            <SelectContent>
              {keyOptions.map((key) => {
                const label = directoryKeyLabel({ key });
                return (
                  <SelectItem key={key} value={key} {...(label === key ? {} : { description: key })}>
                    {label}
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
        </FormRow>
        <FormGridAction>
          <span className="text-center text-muted-foreground" aria-hidden="true">
            ⇄
          </span>
        </FormGridAction>
        <FormRow label="Checkstack sign-in method" htmlFor="bs-checkstack-provider">
          <Select
            value={input.checkstackProvider}
            onValueChange={(checkstackProvider) => change({ checkstackProvider })}
          >
            <SelectTrigger id="bs-checkstack-provider">
              <SelectValue placeholder="Choose a sign-in method" />
            </SelectTrigger>
            <SelectContent>
              {strategyList.map((strategy) => (
                <SelectItem key={strategy.id} value={strategy.id}>
                  {strategy.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormRow>
      </FormGrid>
      <Button
        variant="secondary"
        size="sm"
        disabled={input.checkstackProvider === "" || busy}
        onClick={() => void previewMatches()}
      >
        Preview matches
      </Button>
      <StatusLine status={status} />
      {shown !== null && (
        <MatchPreview preview={shown.preview} busy={busy} onLink={() => void link(shown)} />
      )}
    </div>
  );
}

/** An account as people know it: the name, and the address when there is one. */
const accountText = ({ name, email }: CheckstackAccount) => (email ? `${name} (${email})` : name);

type MatchRow = IdentityMappingPreview["matched"][number];

const matchColumns: ListColumns<MatchRow> = {
  name: {
    nameOf: "Backstage user",
    text: ({ userRef }) => entityDisplayName({ entityRef: userRef }),
    searchValue: ({ userRef }) => userRef,
  },
  facts: [
    {
      id: "account",
      header: "Checkstack account",
      priority: "high",
      card: true,
      width: "16rem",
      searchValue: ({ account }) => accountText(account),
      sortValue: ({ account }) => account.name,
      cell: ({ account }) => (
        <span className="block min-w-0">
          <span className="block break-words">{account.name}</span>
          {account.email && (
            <span className="block break-all text-xs text-muted-foreground">{account.email}</span>
          )}
        </span>
      ),
    },
    {
      id: "key",
      header: "Matching value",
      priority: "medium",
      card: true,
      width: "14rem",
      searchValue: ({ key }) => key,
      cell: ({ key }) => <span className="break-all text-muted-foreground">{key}</span>,
    },
  ],
};

function MatchPreview({
  preview,
  busy,
  onLink,
}: {
  preview: IdentityMappingPreview;
  busy: boolean;
  onLink: () => void;
}): React.ReactElement {
  const { counts, matched, ambiguous } = preview;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <CountChip count={counts.matched} label={`${counts.matched} matched`} tone="ok" />
        <CountChip
          count={counts.noAccount}
          label={`${counts.noAccount} without an account`}
          tone="neutral"
        />
        <CountChip
          count={counts.ambiguous}
          label={`${countLabel({ count: counts.ambiguous, singular: "value" })} shared by several people`}
          tone="warn"
        />
      </div>
      {matched.length > 0 && (
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Check that every person gets the right account. The links are marked "Linked by an admin".
          </p>
          <DataTable
            surface={false}
            noun={{ singular: "match", plural: "matches" }}
            data={matched}
            columns={matchColumns}
            getRowId={({ userRef }) => userRef}
          />
          <Button size="sm" disabled={busy} onClick={onLink}>
            Link {countLabel({ count: matched.length, singular: "account" })}
          </Button>
        </div>
      )}
      {ambiguous.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-medium">Shared by several people</h3>
          <p className="text-sm text-muted-foreground">
            If two people match, neither is linked. Fix the value in Backstage or in the directory.
          </p>
          <ul className="space-y-2">
            {ambiguous.map((entry) => (
              <li
                key={entry.key}
                className="space-y-1 rounded-md border border-border bg-surface-inset p-3 text-sm"
              >
                <p className="break-all font-medium">{entry.key}</p>
                <p className="break-words text-muted-foreground">
                  Backstage:{" "}
                  {entry.userRefs.map((entityRef) => entityDisplayName({ entityRef })).join(", ")}
                </p>
                <p className="break-words text-muted-foreground">
                  Checkstack: {entry.accounts.map((account) => accountText(account)).join(", ")}
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
