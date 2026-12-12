import React, { useState } from "react";
import { usePluginClient } from "@checkstack/frontend-api";
import { countLabel } from "@checkstack/common";
import {
  BackstageApi,
  type BackstageImportPlan,
  type DirectoryMatch,
  type IdentityMappingPreview,
  type TeamSyncPlan,
} from "@checkstack/backstage-common";
import {
  Badge,
  Button,
  EmptyState,
  Input,
  LoadingSpinner,
  QueryBoundary,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsPageLayout,
  SettingsSection,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  useConfirm,
} from "@checkstack/ui";

/**
 * Settings > Organization > Backstage setup: the admin surface for the import,
 * the team sync and the identity mapping. Each section previews a dry run and
 * then applies it, so nothing is written without the admin seeing it first.
 */

interface ProviderOption {
  id: string;
  target: string;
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
      <SelectTrigger className="w-80" aria-label="Backstage provider">
        <SelectValue placeholder="Choose a Backstage provider" />
      </SelectTrigger>
      <SelectContent>
        {providers.map((provider) => (
          <SelectItem key={provider.id} value={provider.id}>
            {provider.target}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function BackstageSetupPage(): React.ReactElement {
  const client = usePluginClient(BackstageApi);
  const providers = client.listImportProviders.useGatedQuery({});
  const [providerId, setProviderId] = useState("");

  return (
    <SettingsPageLayout title="Backstage setup">
      <QueryBoundary
        query={providers}
        resource="the Backstage providers"
        loading={<LoadingSpinner />}
      >
        {(list) =>
          list.length === 0 ? (
            <EmptyState
              title="No Backstage provider yet"
              description="Add a GitOps provider of type Backstage under Settings > GitOps first."
            />
          ) : (
            <>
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
              <SettingsSection
                id="identity-matching"
                title="Identity matching"
                description="Match Backstage users to Checkstack accounts by a directory key. An ambiguous key never links."
              >
                <IdentitySection
                  client={client}
                  providers={list}
                  providerId={providerId}
                  setProviderId={setProviderId}
                />
              </SettingsSection>
            </>
          )
        }
      </QueryBoundary>
    </SettingsPageLayout>
  );
}

type Client = ReturnType<typeof usePluginClient<typeof BackstageApi>>;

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
    <QueryBoundary query={preview} resource="the import preview" loading={<LoadingSpinner />}>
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
              <TableRow key={entry.entityRef}>
                <TableCell>
                  <Badge variant={entry.action === "create" ? "default" : "secondary"}>
                    {entry.action}
                  </Badge>
                </TableCell>
                <TableCell className="font-mono text-xs">
                  {entry.sourceUrl ? (
                    <a
                      href={entry.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="underline underline-offset-2"
                    >
                      {entry.entityRef}
                    </a>
                  ) : (
                    entry.entityRef
                  )}
                </TableCell>
                <TableCell>{entry.systemName}</TableCell>
              </TableRow>
            ))}
            {plan.orphan.map((name) => (
              <TableRow key={`orphan-${name}`}>
                <TableCell>
                  <Badge variant="destructive">orphan</Badge>
                </TableCell>
                <TableCell className="text-muted-foreground">(removed from the catalog)</TableCell>
                <TableCell>{name}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </div>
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
  const preview = client.previewTeamSync.useMutation({
    toast: { ok: "Preview ready", fail: "Could not preview the team sync" },
  });
  const apply = client.applyTeamSync.useMutation({
    toast: { ok: "Team sync applied", fail: "Could not apply the team sync" },
  });

  return (
    <div className="space-y-4">
      <ProviderSelect providers={providers} value={providerId} onChange={setProviderId} />
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="secondary"
          size="sm"
          disabled={providerId === "" || preview.isPending}
          onClick={() => {
            if (providerId === "") return;
            void preview.mutateAsync({ providerId }).then(setPlan);
          }}
        >
          Preview sync
        </Button>
        <Button
          size="sm"
          disabled={providerId === "" || plan === null || apply.isPending}
          onClick={async () => {
            const ok = await confirm({
              title: "Apply the team sync?",
              description:
                "Creates the teams the import manages and adds/removes the members a sync would. A member added by hand is never removed.",
              confirmLabel: "Apply team sync",
            });
            if (ok) {
              await apply.mutateAsync({ providerId });
              setPlan(null);
            }
          }}
        >
          Apply sync
        </Button>
      </div>
      {plan !== null && <TeamSyncPlanView plan={plan} />}
    </div>
  );
}

function TeamSyncPlanView({ plan }: { plan: TeamSyncPlan }): React.ReactElement {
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
              <TableHead>Add</TableHead>
              <TableHead>Remove</TableHead>
              <TableHead>Unresolved</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {plan.teams.map((entry) => (
              <TableRow key={entry.groupRef}>
                <TableCell>{entry.teamName}</TableCell>
                <TableCell>
                  <Badge variant={entry.action === "create" ? "default" : "secondary"}>
                    {entry.action}
                  </Badge>
                </TableCell>
                <TableCell>+{entry.addMembers.length}</TableCell>
                <TableCell>-{entry.removeMembers.length}</TableCell>
                <TableCell className="text-muted-foreground">
                  {entry.unresolvedMembers.length}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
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
  const confirm = useConfirm();
  const [backstageKey, setBackstageKey] = useState("backstage.io/ldap-dn");
  const [checkstackProvider, setCheckstackProvider] = useState("ldap");
  const [preview, setPreview] = useState<IdentityMappingPreview | null>(null);
  const runPreview = client.previewIdentityMapping.useMutation({
    toast: { ok: "Dry run ready", fail: "Could not run the dry run" },
  });
  const confirmMatches = client.confirmIdentityMapping.useMutation({
    toast: { ok: "Links confirmed", fail: "Could not confirm the links" },
  });

  return (
    <div className="space-y-4">
      <ProviderSelect providers={providers} value={providerId} onChange={setProviderId} />
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm">
          Backstage user entity
          <Input
            value={backstageKey}
            onChange={(event) => setBackstageKey(event.target.value)}
            className="w-72"
            aria-label="Backstage user entity key"
          />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          Checkstack account
          <Input
            value={checkstackProvider}
            onChange={(event) => setCheckstackProvider(event.target.value)}
            className="w-56"
            aria-label="Checkstack sign-in provider"
          />
        </label>
        <Button
          variant="secondary"
          size="sm"
          disabled={providerId === "" || runPreview.isPending}
          onClick={() => {
            if (providerId === "") return;
            void runPreview
              .mutateAsync({ providerId, backstageKey, checkstackProvider })
              .then(setPreview);
          }}
        >
          Run dry run
        </Button>
      </div>
      {preview !== null && (
        <IdentityPreviewView
          preview={preview}
          busy={confirmMatches.isPending}
          onConfirm={async (matches) => {
            const ok = await confirm({
              title: `Link ${matches.length} account(s)?`,
              description:
                "Each match is stored as an admin-mapped (vouched) link, labelled 'linked by admin mapping'. It is not proof by the person.",
              confirmLabel: "Confirm links",
            });
            if (ok) await confirmMatches.mutateAsync({ providerId, matches });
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
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="default">{preview.counts.matched} match</Badge>
        <Badge variant="secondary">{preview.counts.noAccount} no account yet</Badge>
        <Badge variant="destructive">
          {countLabel({ count: preview.counts.ambiguous, singular: "ambiguous key" })}
        </Badge>
      </div>
      {preview.matched.length > 0 && (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Backstage user</TableHead>
                <TableHead>Checkstack account</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {preview.matched.map((match) => (
                <TableRow key={match.userRef}>
                  <TableCell className="font-mono text-xs">{match.userRef}</TableCell>
                  <TableCell className="font-mono text-xs">{match.userId}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <Button size="sm" disabled={busy} onClick={() => onConfirm(preview.matched)}>
            Confirm {preview.matched.length} match(es)
          </Button>
        </>
      )}
      {preview.ambiguous.length > 0 && (
        <div className="space-y-1">
          <p className="text-sm font-medium">Ambiguous keys (never linked automatically)</p>
          {preview.ambiguous.map((entry) => (
            <p key={entry.key} className="text-xs text-muted-foreground">
              <Badge variant="destructive">Ambiguous</Badge>{" "}
              <span className="font-mono">{entry.key}</span>: {entry.userRefs.length} Backstage
              user(s), {entry.userIds.length} Checkstack account(s)
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
