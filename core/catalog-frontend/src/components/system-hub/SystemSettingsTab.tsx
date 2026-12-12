import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import {
  ExtensionComponent,
  useApi,
  usePluginClient,
  useSlotExtensions,
} from "@checkstack/frontend-api";
import { resolveRoute, type Gate } from "@checkstack/common";
import {
  CatalogApi,
  catalogRoutes,
  safeLinkHref,
  SystemSettingsSectionsSlot,
  type System,
  type SystemSettingsSectionContext,
} from "@checkstack/catalog-common";
import { GitOpsLockBanner } from "@checkstack/gitops-frontend";
import { authApiRef } from "@checkstack/auth-frontend/api";
import {
  Button,
  QueryBoundary,
  Skeleton,
  useConfirm,
} from "@checkstack/ui";
import { formatDate } from "../../utils/formatDate.logic";
import { normalizeMetadata } from "../../utils/normalizeMetadata.logic";
import { ContactsEditor } from "../ContactsEditor";
import { SystemLinksEditor } from "../SystemLinksEditor";
import { SystemEditor } from "../SystemEditor";
import { SystemAccessSection } from "./SystemAccessSection";
import { railContacts } from "./systemRail.logic";
import { useHubReadAccess } from "./hubReadGate";

/** One settings section: an opaque card with a heading. */
const SettingsSection: React.FC<{
  title: string;
  description?: string;
  action?: React.ReactNode;
  tone?: "danger";
  children: React.ReactNode;
}> = ({ title, description, action, tone, children }) => (
  <section
    aria-label={title}
    className={
      tone === "danger"
        ? "space-y-3 rounded-md border border-status-down bg-card p-4"
        : "space-y-3 rounded-md border border-border bg-card p-4"
    }
  >
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div>
        <h2 className="text-base font-semibold text-foreground">{title}</h2>
        {description && (
          <p className="text-sm text-muted-foreground">{description}</p>
        )}
      </div>
      {action}
    </div>
    {children}
  </section>
);

/** A `SystemSettingsSectionsSlot` section behind its read gate. */
const GatedSettingsSection: React.FC<{
  gate: Gate;
  children: React.ReactNode;
}> = ({ gate, children }) => {
  const { allowed, loading } = useHubReadAccess({ gate });
  if (loading || !allowed) return null;
  return <>{children}</>;
};

/** Plugin-contributed settings sections, by `order`, each in its own card. */
const ContributedSections: React.FC<{ context: SystemSettingsSectionContext }> = ({
  context,
}) => {
  const extensions = useSlotExtensions(SystemSettingsSectionsSlot);
  const ordered = useMemo(
    () =>
      extensions.toSorted(
        (a, b) => (a.metadata?.order ?? 0) - (b.metadata?.order ?? 0),
      ),
    [extensions],
  );
  return (
    <>
      {ordered.map((extension) => {
        const section = (
          <SettingsSection key={extension.id} title={extension.metadata?.title ?? ""}>
            <ExtensionComponent extension={extension} context={context} />
          </SettingsSection>
        );
        const gate = extension.metadata?.readGate;
        return gate ? (
          <GatedSettingsSection key={extension.id} gate={gate}>
            {section}
          </GatedSettingsSection>
        ) : (
          section
        );
      })}
    </>
  );
};

/**
 * The hub's Settings tab: everything ABOUT the system, read-only for viewers
 * and editable inline for managers (no dialogs): about and metadata,
 * contacts, links, groups, ownership and team access, notifications,
 * plugin sections (`SystemSettingsSectionsSlot`, e.g. Assistant memory) and
 * a danger zone. GitOps-managed systems are locked for editing.
 */
export const SystemSettingsTab: React.FC<{
  system: System;
  canManageSystem: boolean;
  isGitOpsLocked: boolean;
  lockBanner: React.ComponentProps<typeof GitOpsLockBanner>["provenance"] | undefined;
}> = ({ system, canManageSystem, isGitOpsLocked, lockBanner }) => {
  const client = usePluginClient(CatalogApi);
  const authApi = useApi(authApiRef);
  const { data: session } = authApi.useSession();
  const navigate = useNavigate();
  const [editorOpen, setEditorOpen] = useState(false);
  const confirm = useConfirm();
  const canEdit = canManageSystem && !isGitOpsLocked;

  const updateSystem = client.updateSystem.useGatedMutation({
    // A failed update is shown inline in the SystemEditor (mutateAsync below).
    toast: { ok: "System updated" },
    gateInput: { id: system.id },
    onSuccess: () => {
      setEditorOpen(false);
    },
  });
  const deleteSystem = client.deleteSystem.useGatedMutation({
    toast: { ok: "System deleted", fail: "Failed to delete system" },
    gateInput: { id: system.id },
    onSuccess: () => {
      void navigate(resolveRoute(catalogRoutes.routes.home));
    },
  });
  const requestDelete = async () => {
    const confirmed = await confirm({
      title: "Delete system",
      description: `Delete "${system.name}"? It is removed from every group and environment.`,
      confirmLabel: "Delete",
      variant: "danger",
    });
    if (confirmed) deleteSystem.mutate({ id: system.id });
  };

  // Gate-fused: contacts need a signed-in caller (`authenticated`), so a
  // guest never calls it and sees no Contacts section. Each section renders
  // its "none" line only for a READY empty list; a failure shows the error.
  const contactsRead = client.listSystemContacts.useGatedQuery({
    systemId: system.id,
  });
  const linksRead = client.listSystemLinks.useGatedQuery({ systemId: system.id });
  const groupsRead = client.listSystemGroups.useGatedQuery({ systemId: system.id });
  const metadata = normalizeMetadata(system.metadata);
  const sectionContext: SystemSettingsSectionContext = {
    system,
    canManageSystem,
    isGitOpsLocked,
  };

  return (
    <div className="max-w-4xl space-y-4">
      {canManageSystem && isGitOpsLocked && lockBanner && (
        <GitOpsLockBanner provenance={lockBanner} />
      )}

      <SettingsSection
        title="About"
        action={
          updateSystem.allowed && !isGitOpsLocked ? (
            <Button variant="secondary" size="sm" onClick={() => setEditorOpen(true)}>
              Edit system
            </Button>
          ) : undefined
        }
      >
        <p className="text-sm text-foreground">
          {system.description || "No description provided"}
        </p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-muted-foreground">Created</dt>
          <dd className="numeric">{formatDate(system.createdAt)}</dd>
          <dt className="text-muted-foreground">Updated</dt>
          <dd className="numeric">{formatDate(system.updatedAt)}</dd>
          {metadata.map(({ key, displayValue }) => (
            <React.Fragment key={key}>
              <dt className="text-muted-foreground">{key}</dt>
              <dd className="min-w-0 truncate font-mono text-xs leading-5">
                {displayValue}
              </dd>
            </React.Fragment>
          ))}
        </dl>
      </SettingsSection>

      {contactsRead.state !== "denied" && (
      <SettingsSection title="Contacts" description="People and mailboxes to reach about this system.">
        {canEdit ? (
          <ContactsEditor systemId={system.id} />
        ) : (
          <QueryBoundary
            query={contactsRead}
            resource="contacts"
            loading={<Skeleton className="h-4 w-1/2" />}
            empty={
              <p className="text-sm text-muted-foreground">No contacts assigned</p>
            }
          >
            {(contacts) => (
          <ul className="space-y-1 text-sm">
            {railContacts(contacts).map((contact) => (
              <li key={contact.id} className="flex gap-2">
                {contact.email ? (
                  <a href={`mailto:${contact.email}`} className="text-link hover:underline">
                    {contact.name}
                  </a>
                ) : (
                  <span>{contact.name}</span>
                )}
                {contact.label && (
                  <span className="text-muted-foreground">{contact.label}</span>
                )}
              </li>
            ))}
          </ul>
            )}
          </QueryBoundary>
        )}
      </SettingsSection>
      )}

      {linksRead.state !== "denied" && (
      <SettingsSection title="Links" description="Runbooks, boards and dashboards for this system.">
        {canEdit ? (
          <SystemLinksEditor systemId={system.id} />
        ) : (
          <QueryBoundary
            query={linksRead}
            resource="links"
            loading={<Skeleton className="h-4 w-1/2" />}
            empty={<p className="text-sm text-muted-foreground">No links</p>}
          >
            {(links) => (
          <ul className="space-y-1 text-sm">
            {links.map((link) => (
              <li key={link.id}>
                <a
                  href={safeLinkHref(link.url)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-link hover:underline"
                >
                  {link.label ?? link.url}
                </a>
              </li>
            ))}
          </ul>
            )}
          </QueryBoundary>
        )}
      </SettingsSection>
      )}

      {groupsRead.state !== "denied" && (
      <SettingsSection title="Groups">
        <QueryBoundary
          query={groupsRead}
          resource="groups"
          loading={<Skeleton className="h-4 w-1/2" />}
          empty={
            <p className="text-sm text-muted-foreground">Not part of any group</p>
          }
        >
          {(groups) => (
          <p className="text-sm text-foreground">
            {groups.map((group) => group.name).join(", ")}
          </p>
          )}
        </QueryBoundary>
      </SettingsSection>
      )}

      {session && (
        <SettingsSection
          title="Access"
          description="Which teams look after this system, and what they can do."
        >
          <SystemAccessSection
            system={system}
            canManageSystem={canManageSystem}
          />
        </SettingsSection>
      )}

      <ContributedSections context={sectionContext} />

      {deleteSystem.allowed && !isGitOpsLocked && (
        <SettingsSection
          title="Danger zone"
          tone="danger"
          description="Deleting a system removes it from every group and environment. This cannot be undone."
          action={
            <Button variant="destructive" size="sm" onClick={() => void requestDelete()}>
              Delete system
            </Button>
          }
        >
          {null}
        </SettingsSection>
      )}

      <SystemEditor
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        mode="edit"
        onSave={async (data) => {
          // Ownership is create-only: an edit never carries teamId.
          await updateSystem.mutateAsync({
            id: system.id,
            data: {
              name: data.name,
              description: data.description,
              metadata: data.metadata,
            },
          });
        }}
        initialData={{
          id: system.id,
          name: system.name,
          description: system.description ?? undefined,
          metadata: system.metadata,
        }}
      />
    </div>
  );
};
