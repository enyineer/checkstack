import React, { useState } from "react";
import { directoryKeyLabel, entityDisplayName } from "./entity-display";
import {
  accessApiRef,
  readyData,
  useApi,
  usePluginClient,
} from "@checkstack/frontend-api";
import { countLabel } from "@checkstack/common";
import { AuthApi } from "@checkstack/auth-common";
import { gitopsSettingsPage } from "@checkstack/gitops-common";
import {
  BACKSTAGE_DIRECTORY_KEY_OPTIONS,
  BACKSTAGE_SAME_IDP_SUBJECT_KEYS,
  BackstageApi,
  defaultBackstageKeyForMethod,
  type BackstageImportPlan,
  type BackstageImportPlanEntry,
  type BackstageIdentityMatchMethod,
  type DirectoryMatch,
  type IdentityMappingPreview,
  type TeamSyncPlan,
  type TeamSyncPlanEntry,
  type UnresolvedTeamMember,
} from "@checkstack/backstage-common";
import {
  Badge,
  Button,
  EmptyState,
  QueryBoundary,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  IdText,
  SettingsLink,
  SettingsSection,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useConfirm,
  useInitOnceForKey,
  FormGrid,
  FormRow,
  FormGridAction,
  FormError,
  OptionCard,
  OptionCardGroup,
} from "@checkstack/ui";

import { chipToneClass } from "./setup-chips";

/**
 * The Setup tab of Settings > Organization > Backstage: the admin surface for the import,
 * the team sync and the identity mapping. Each section previews a dry run and
 * then applies it, so nothing is written without the admin seeing it first.
 *
 * Every action reports inline (one status line per section, replaced on the
 * next action) rather than as a stack of toasts, so the results never overlap.
 */

interface ProviderOption {
  id: string;
  /** A name admins read, e.g. "Backstage (production)". */
  name: string;
  /** The catalog URL, shown as secondary text. */
  target: string;
}

/** A count chip whose tone follows the value: zero is neutral, never a warning. */
function CountChip({
  count,
  label,
  tone,
}: {
  count: number;
  label: string;
  tone: "ok" | "warn" | "down" | "neutral";
}): React.ReactElement {
  return (
    <Badge variant="outline" className={chipToneClass({ count, tone })}>
      {label}
    </Badge>
  );
}

function ProviderSelect({
  providers,
  value,
  onChange,
}: {
  providers: readonly ProviderOption[];
  value: string;
  onChange: (id: string) => void;
}): React.ReactElement {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className="w-full max-w-96" aria-label="Backstage provider">
        <SelectValue placeholder="Choose a Backstage provider" />
      </SelectTrigger>
      <SelectContent>
        {providers.map((provider) => (
          <SelectItem key={provider.id} value={provider.id}>
            <span className="flex flex-col items-start gap-0.5">
              <span>{provider.name}</span>
              <span className="font-mono text-xs text-muted-foreground">
                {provider.target}
              </span>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function BackstageSetupSection(): React.ReactElement {
  const client = usePluginClient(BackstageApi);
  const providers = client.listImportProviders.useGatedQuery({});
  const [providerId, setProviderId] = useState("");
  // The tab opens for anyone who may do ONE of the three; each card is for who
  // may do that one.
  const accessApi = useApi(accessApiRef);
  const teamSync = accessApi.useProcedureAccess(BackstageApi.contract.applyTeamSync);
  const identity = accessApi.useProcedureAccess(
    BackstageApi.contract.confirmIdentityMapping,
  );

  return (
      <QueryBoundary
        query={providers}
        resource="the Backstage providers"
        kind="form"
      >
        {(list) =>
          list.length === 0 ? (
            <EmptyState
              title="No Backstage provider yet"
              description={
                <>
                  Create a provider of type Backstage in{" "}
                  <SettingsLink page={gitopsSettingsPage} /> first.
                </>
              }
            />
          ) : (
            <div className="space-y-4">
              <SettingsSection
                id="import-preview"
                title="Import preview"
                description="What a catalog sync would create, update and orphan. Nothing is written."
              >
                <ImportPreviewSection
                  client={client}
                  providers={list}
                  providerId={providerId}
                  setProviderId={setProviderId}
                />
              </SettingsSection>
              {teamSync.allowed && (
                <SettingsSection
                  id="team-sync"
                  title="Team sync"
                  description="Create one Checkstack team per Backstage owner group and keep its membership in step. A member added by hand is never removed."
                >
                  <TeamSyncSection
                    client={client}
                    providers={list}
                    providerId={providerId}
                    setProviderId={setProviderId}
                  />
                </SettingsSection>
              )}
              {identity.allowed && (
                <SettingsSection
                  id="identity-matching"
                  title="Identity matching"
                  description="Match Backstage users to Checkstack accounts. An ambiguous key never links."
                >
                  <IdentitySection
                    client={client}
                    providers={list}
                    providerId={providerId}
                    setProviderId={setProviderId}
                  />
                </SettingsSection>
              )}
            </div>
          )
        }
      </QueryBoundary>
  );
}

type Client = ReturnType<typeof usePluginClient<typeof BackstageApi>>;

/** The inline status line of a section (replaced, never stacked). */
function StatusLine({
  status,
}: {
  status: { kind: "ok" | "error"; text: string } | null;
}): React.ReactElement | null {
  if (status === null) return null;
  if (status.kind === "error") return <FormError>{status.text}</FormError>;
  return (
    <p role="status" className="text-sm text-status-up-text">
      {status.text}
    </p>
  );
}

function ImportPreviewSection({
  client,
  providers,
  providerId,
  setProviderId,
}: {
  client: Client;
  providers: readonly ProviderOption[];
  providerId: string;
  setProviderId: (id: string) => void;
}): React.ReactElement {
  return (
    <div className="space-y-4">
      <ProviderSelect providers={providers} value={providerId} onChange={setProviderId} />
      {providerId === "" ? (
        <p className="text-sm text-muted-foreground">Choose a provider to preview.</p>
      ) : (
        <ImportPreviewBody client={client} providerId={providerId} />
      )}
    </div>
  );
}

function ImportPreviewBody({
  client,
  providerId,
}: {
  client: Client;
  providerId: string;
}): React.ReactElement {
  const preview = client.previewImport.useGatedQuery({ providerId });
  return (
    <QueryBoundary query={preview} resource="the import preview">
      {(result) =>
        !result.ok || result.plan === null ? (
          <p className="text-sm text-muted-foreground">
            Could not read the catalog: {result.error ?? "unknown error"}
          </p>
        ) : (
          <ImportPlan plan={result.plan} />
        )
      }
    </QueryBoundary>
  );
}

function ImportPlan({ plan }: { plan: BackstageImportPlan }): React.ReactElement {
  return (
    <div className="space-y-3">
      <p className="text-sm font-medium">{plan.summary}</p>
      {plan.create.length === 0 && plan.update.length === 0 && plan.orphan.length === 0 ? (
        <EmptyState
          title="Nothing to import"
          description="No entity in the catalog carries the import annotation inside the allow-list."
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Action</TableHead>
              <TableHead>Catalog entity</TableHead>
              <TableHead>Checkstack system</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {[...plan.create, ...plan.update].map((entry) => (
              <ImportPlanRow key={entry.entityRef} entry={entry} />
            ))}
            {plan.orphan.map((name) => (
              <TableRow key={`orphan-${name}`}>
                <TableCell>
                  <Badge variant="destructive">orphan</Badge>
                </TableCell>
                <TableCell className="text-muted-foreground">(removed from the catalog)</TableCell>
                <TableCell>
                  <IdText value={name} className="text-xs text-muted-foreground" />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
  );
}

function ImportPlanRow({ entry }: { entry: BackstageImportPlanEntry }): React.ReactElement {
  return (
    <TableRow>
      <TableCell>
        <Badge variant={entry.action === "create" ? "default" : "secondary"}>
          {entry.action}
        </Badge>
      </TableCell>
      <TableCell className="text-sm" title={entry.entityRef}>
        {entry.sourceUrl ? (
          <a
            href={entry.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-2"
          >
            {entityDisplayName({ entityRef: entry.entityRef })}
          </a>
        ) : (
          entityDisplayName({ entityRef: entry.entityRef })
        )}
      </TableCell>
      <TableCell>
        {/* The system's title only: its generated name is plumbing, and the entity ref is the column before. */}
        <span>{entry.systemName}</span>
      </TableCell>
    </TableRow>
  );
}

function TeamSyncSection({
  client,
  providers,
  providerId,
  setProviderId,
}: {
  client: Client;
  providers: readonly ProviderOption[];
  providerId: string;
  setProviderId: (id: string) => void;
}): React.ReactElement {
  const confirm = useConfirm();
  const [plan, setPlan] = useState<TeamSyncPlan | null>(null);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const preview = client.previewTeamSync.useMutation();
  const apply = client.applyTeamSync.useMutation();

  return (
    <div className="space-y-4">
      <ProviderSelect providers={providers} value={providerId} onChange={setProviderId} />
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="secondary"
          size="sm"
          disabled={providerId === "" || preview.isPending}
          onClick={async () => {
            if (providerId === "") return;
            setStatus(null);
            try {
              const next = await preview.mutateAsync({ providerId });
              setPlan(next);
              setStatus({ kind: "ok", text: "Preview ready." });
            } catch {
              setStatus({ kind: "error", text: "Could not preview the team sync." });
            }
          }}
        >
          Preview sync
        </Button>
        <Button
          size="sm"
          disabled={providerId === "" || plan === null || apply.isPending}
          onClick={async () => {
            const ok = await confirm.confirmAction({
                action: "apply",
                type: "team sync",
                name: "the team sync",
                effect:
                  "Creates the teams the import manages and adds or removes the members a sync would. A member added by hand is never removed.",
              });
            if (!ok) return;
            setStatus(null);
            try {
              const result = await apply.mutateAsync({ providerId });
              setPlan(null);
              setStatus({
                kind: "ok",
                text: `Team sync applied: ${result.created} created, ${result.updated} updated, +${result.added} / -${result.removed}, ${result.unresolvedMembers.length} unresolved.`,
              });
            } catch {
              setStatus({ kind: "error", text: "Could not apply the team sync." });
            }
          }}
        >
          Apply sync
        </Button>
      </div>
      <StatusLine status={status} />
      {plan !== null && <TeamSyncPlanView plan={plan} />}
    </div>
  );
}

const MAPPING_SOURCE_LABEL: Record<TeamSyncPlanEntry["mappingSource"], string> = {
  map: "mapped by admin",
  name: "matched by name",
  fallback: "fallback team",
  new: "new team",
};

function TeamSyncPlanView({ plan }: { plan: TeamSyncPlan }): React.ReactElement {
  const unresolved: UnresolvedTeamMember[] = plan.teams.flatMap((entry) =>
    entry.unresolvedMembers.map((userRef) => ({ teamName: entry.teamName, userRef })),
  );
  return (
    <div className="space-y-3">
      <p className="text-sm font-medium">{plan.summary}</p>
      {plan.teams.length === 0 ? (
        <EmptyState title="No groups to sync" description="The catalog has no owner groups." />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Team</TableHead>
              <TableHead>Action</TableHead>
              <TableHead>Target</TableHead>
              <TableHead>Add</TableHead>
              <TableHead>Remove</TableHead>
              <TableHead>Unresolved</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {plan.teams.map((entry) => (
              <TableRow key={entry.groupRef}>
                <TableCell>
                  <span className="flex flex-col gap-0.5">
                    <span>{entry.teamName}</span>
                    <span className="font-mono text-xs text-muted-foreground">
                      {entry.groupRef}
                    </span>
                  </span>
                </TableCell>
                <TableCell>
                  <Badge variant={entry.action === "create" ? "default" : "secondary"}>
                    {entry.action}
                  </Badge>
                </TableCell>
                <TableCell className="text-sm text-muted-foreground">
                  {MAPPING_SOURCE_LABEL[entry.mappingSource]}
                </TableCell>
                <TableCell>+{entry.addMembers.length}</TableCell>
                <TableCell>-{entry.removeMembers.length}</TableCell>
                <TableCell>
                  <CountChip
                    count={entry.unresolvedMembers.length}
                    label={String(entry.unresolvedMembers.length)}
                    tone="warn"
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {unresolved.length > 0 && (
        <div className="space-y-1">
          <p className="text-sm font-medium">Unresolved members</p>
          <p className="text-xs text-muted-foreground">
            These Backstage users have no Checkstack account yet, so they are never added. They
            join the team once they sign in to Checkstack and the sync runs again.
          </p>
          {unresolved.map((entry) => (
            <p key={`${entry.teamName}-${entry.userRef}`} className="text-xs">
              <span className="font-mono">{entry.userRef}</span>
              <span className="text-muted-foreground"> in {entry.teamName}</span>
            </p>
          ))}
        </div>
      )}
      {plan.orphanTeamIds.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {plan.orphanTeamIds.length} managed team(s) no group maps to any more. They are kept for
          review.
        </p>
      )}
    </div>
  );
}

const METHOD_CARDS: Array<{
  id: BackstageIdentityMatchMethod | "connect";
  title: string;
  description: string;
}> = [
  {
    id: "connect",
    title: "Connect button",
    description: "Each person signs in once. Always on.",
  },
  {
    id: "same-idp",
    title: "Same SSO",
    description: "Matches by the sign-in provider's user id.",
  },
  {
    id: "directory",
    title: "Directory key",
    description: "For LDAP and other providers.",
  },
];

function IdentitySection({
  client,
  providers,
  providerId,
  setProviderId,
}: {
  client: Client;
  providers: readonly ProviderOption[];
  providerId: string;
  setProviderId: (id: string) => void;
}): React.ReactElement {
  const authClient = usePluginClient(AuthApi);
  const strategies = authClient.getEnabledStrategies.useGatedQuery({});
  const strategyList = readyData(strategies) ?? [];
  const confirm = useConfirm();
  const [method, setMethod] = useState<BackstageIdentityMatchMethod>("directory");
  const [backstageKey, setBackstageKey] = useState(
    defaultBackstageKeyForMethod({ method: "directory" }),
  );
  const [checkstackProvider, setCheckstackProvider] = useState("");
  const [preview, setPreview] = useState<IdentityMappingPreview | null>(null);
  const [status, setStatus] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const runPreview = client.previewIdentityMapping.useMutation();
  const confirmMatches = client.confirmIdentityMapping.useMutation();

  // Default the Checkstack side to a real sign-in provider once the list loads,
  // so the picker never hides its own value behind a placeholder. Seeded once
  // per first strategy id, so a background refetch never resets the choice.
  useInitOnceForKey({
    value: strategyList[0],
    key: strategyList[0]?.id,
    onInit: (first) => {
    setCheckstackProvider((current) =>
      strategyList.some((strategy) => strategy.id === current) ? current : first.id,
    );
  },
  });

  const keyOptions =
    method === "same-idp" ? BACKSTAGE_SAME_IDP_SUBJECT_KEYS : BACKSTAGE_DIRECTORY_KEY_OPTIONS;

  const chooseMethod = (next: BackstageIdentityMatchMethod): void => {
    setMethod(next);
    setBackstageKey(defaultBackstageKeyForMethod({ method: next }));
    setPreview(null);
    setStatus(null);
  };

  return (
    <div className="space-y-4">
      <ProviderSelect providers={providers} value={providerId} onChange={setProviderId} />
      <OptionCardGroup
        ariaLabel="How to match people"
        columns={3}
        value={method}
        onValueChange={(next) => chooseMethod(next as BackstageIdentityMatchMethod)}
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
        <FormRow label="Backstage user entity" htmlFor="bs-user-entity-key">
          <Select
            value={backstageKey}
            onValueChange={(value) => {
              setBackstageKey(value);
              setPreview(null);
            }}
          >
            <SelectTrigger id="bs-user-entity-key" aria-label="Backstage user entity key">
              <SelectValue placeholder="Choose a key" />
            </SelectTrigger>
            <SelectContent>
              {keyOptions.map((key) => (
                <SelectItem key={key} value={key}>
                  <span className="text-sm">{directoryKeyLabel({ key })}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormRow>
        <FormGridAction>
          <span className="text-center text-muted-foreground" aria-hidden="true">
            ⇄
          </span>
        </FormGridAction>
        <FormRow label="Checkstack account" htmlFor="bs-checkstack-provider">
          <Select value={checkstackProvider} onValueChange={setCheckstackProvider}>
            <SelectTrigger id="bs-checkstack-provider" aria-label="Checkstack sign-in provider">
              <SelectValue placeholder="Choose a sign-in provider" />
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
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="secondary"
          size="sm"
          disabled={providerId === "" || checkstackProvider === "" || runPreview.isPending}
          onClick={async () => {
            if (providerId === "" || checkstackProvider === "") return;
            setStatus(null);
            try {
              const next = await runPreview.mutateAsync({
                providerId,
                method,
                backstageKey,
                checkstackProvider,
              });
              setPreview(next);
              setStatus({ kind: "ok", text: "Dry run ready." });
            } catch {
              setStatus({ kind: "error", text: "Could not run the dry run." });
            }
          }}
        >
          Run dry run
        </Button>
      </div>
      <StatusLine status={status} />
      {preview !== null && (
        <IdentityPreviewView
          preview={preview}
          busy={confirmMatches.isPending}
          onConfirm={async (matches) => {
            const ok = await confirm.confirmAction({
                action: "link",
                type: matches.length === 1 ? "account" : "accounts",
                name: countLabel({ count: matches.length, singular: "account" }),
                effect:
                  "Each match is stored as linked by an administrator. It is not proof by the person.",
              });
            if (!ok) return;
            setStatus(null);
            try {
              const result = await confirmMatches.mutateAsync({
                providerId,
                method: preview.method,
                backstageKey,
                checkstackProvider,
                matches,
              });
              setStatus({
                kind: "ok",
                text: `Links confirmed: ${result.confirmed} linked, ${result.skipped} skipped.`,
              });
            } catch {
              setStatus({ kind: "error", text: "Could not confirm the links." });
            }
          }}
        />
      )}
    </div>
  );
}

function IdentityPreviewView({
  preview,
  busy,
  onConfirm,
}: {
  preview: IdentityMappingPreview;
  busy: boolean;
  onConfirm: (matches: DirectoryMatch[]) => void;
}): React.ReactElement {
  const methodLabel =
    preview.method === "same-idp" ? "the same sign-in provider" : "a directory key";
  return (
    <div className="space-y-3">
      <p className="text-sm font-medium">Dry run</p>
      <div className="flex flex-wrap items-center gap-2">
        <CountChip
          count={preview.counts.matched}
          label={`${preview.counts.matched} match`}
          tone="ok"
        />
        <CountChip
          count={preview.counts.noAccount}
          label={`${preview.counts.noAccount} no account yet`}
          tone="neutral"
        />
        <CountChip
          count={preview.counts.ambiguous}
          label={countLabel({ count: preview.counts.ambiguous, singular: "ambiguous key" })}
          tone="warn"
        />
      </div>
      {preview.matched.length > 0 && (
        <div className="space-y-2 rounded-md border border-border p-3">
          <p className="text-sm font-medium">
            {preview.matched.length} match(es) by {methodLabel}
          </p>
          <p className="text-xs text-muted-foreground">
            Each confirmed match is stored as an admin-mapped (vouched) link, labelled "linked by
            admin mapping". It is not proof by the person.
          </p>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Backstage user</TableHead>
                <TableHead>Matched on</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {preview.matched.map((match) => (
                <TableRow key={match.userRef}>
                  <TableCell className="font-mono text-xs">{match.userRef}</TableCell>
                  <TableCell className="font-mono text-xs">{match.key}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <Button size="sm" disabled={busy} onClick={() => onConfirm(preview.matched)}>
            Confirm {preview.matched.length} match(es)
          </Button>
        </div>
      )}
      {preview.ambiguous.length > 0 && (
        <div className="space-y-1">
          <p className="text-sm font-medium">Ambiguous keys (never linked automatically)</p>
          {preview.ambiguous.map((entry) => (
            <p key={entry.key} className="text-xs text-muted-foreground">
              <Badge variant="destructive">Ambiguous</Badge>{" "}
              <span className="font-mono">{entry.key}</span>: {entry.userRefs.length} Backstage
              user(s), {entry.userIds.length} Checkstack account(s) share this key, so it is never
              linked automatically.
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
