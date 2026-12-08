import React, { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import {
  accessApiRef,
  ExtensionComponent,
  ExtensionSlot,
  useApi,
  usePluginClient,
  useSlotExtensions,
} from "@checkstack/frontend-api";
import { resolveRoute, type AccessRule } from "@checkstack/common";
import {
  CatalogApi,
  catalogResourceTypes,
  catalogRoutes,
  catalogSystemTarget,
  safeLinkHref,
  SystemMetaSlot,
  SystemSettingsSectionsSlot,
  type System,
  type SystemSettingsSectionContext,
} from "@checkstack/catalog-common";
import { NotificationSubscriptionsManager } from "@checkstack/notification-frontend";
import { GitOpsLockBanner } from "@checkstack/gitops-frontend";
import { TeamAccessEditor } from "@checkstack/auth-frontend";
import { authApiRef } from "@checkstack/auth-frontend/api";
import {
  Button,
  ConfirmationModal,
  toastError,
  toastSuccess,
  useToast,
} from "@checkstack/ui";
import { formatDate } from "../../utils/formatDate.logic";
import { normalizeMetadata } from "../../utils/normalizeMetadata.logic";
import { ContactsEditor } from "../ContactsEditor";
import { SystemLinksEditor } from "../SystemLinksEditor";
import { SystemEditor } from "../SystemEditor";
import { SystemAccessMeta } from "../SystemAccessMeta";
import { railContacts } from "./systemRail.logic";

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

/** A `SystemSettingsSectionsSlot` section behind its read rule. */
const GatedSettingsSection: React.FC<{
  rule: AccessRule;
  children: React.ReactNode;
}> = ({ rule, children }) => {
  const accessApi = useApi(accessApiRef);
  const { allowed, loading } = accessApi.useAccess(rule);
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
        const rule = extension.metadata?.readAccess;
        return rule ? (
          <GatedSettingsSection key={extension.id} rule={rule}>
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
  const toast = useToast();
  const navigate = useNavigate();
  const [editorOpen, setEditorOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const canEdit = canManageSystem && !isGitOpsLocked;

  const updateSystem = client.updateSystem.useGatedMutation({
    gateInput: { id: system.id },
    onSuccess: () => {
      toastSuccess(toast, "System updated");
      setEditorOpen(false);
    },
    onError: (error) => toastError(toast, "Failed to update system", error),
  });
  const deleteSystem = client.deleteSystem.useGatedMutation({
    gateInput: { id: system.id },
    onSuccess: () => {
      toastSuccess(toast, "System deleted");
      void navigate(resolveRoute(catalogRoutes.routes.home));
    },
    onError: (error) => toastError(toast, "Failed to delete system", error),
  });

  const { data: contacts } = client.getSystemContacts.useQuery(
    { systemId: system.id },
    { enabled: !!session },
  );
  const { data: links } = client.getSystemLinks.useQuery({ systemId: system.id });
  const { data: groups } = client.getSystemGroups.useQuery({ systemId: system.id });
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

      <SettingsSection title="Contacts" description="People and mailboxes to reach about this system.">
        {canEdit ? (
          <ContactsEditor systemId={system.id} />
        ) : contacts && contacts.length > 0 ? (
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
        ) : (
          <p className="text-sm text-muted-foreground">No contacts assigned</p>
        )}
      </SettingsSection>

      <SettingsSection title="Links" description="Runbooks, boards and dashboards for this system.">
        {canEdit ? (
          <SystemLinksEditor systemId={system.id} />
        ) : links && links.length > 0 ? (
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
        ) : (
          <p className="text-sm text-muted-foreground">No links</p>
        )}
      </SettingsSection>

      <SettingsSection title="Groups">
        {groups && groups.length > 0 ? (
          <p className="text-sm text-foreground">
            {groups.map((group) => group.name).join(", ")}
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">Not part of any group</p>
        )}
      </SettingsSection>

      <SettingsSection title="Ownership and access">
        <SystemAccessMeta system={system} />
        {canManageSystem && (
          <TeamAccessEditor
            resourceType={catalogResourceTypes.system}
            resourceId={system.id}
            compact
            expanded
          />
        )}
      </SettingsSection>

      {session && (
        <SettingsSection
          title="Notifications"
          description="Get notified when this system changes state."
          action={
            <NotificationSubscriptionsManager
              target={catalogSystemTarget}
              resource={{ systemId: system.id, systemName: system.name }}
            />
          }
        >
          {null}
        </SettingsSection>
      )}

      <ContributedSections context={sectionContext} />
      {/* Deprecated SystemMetaSlot fillers, kept for one release. */}
      <ExtensionSlot slot={SystemMetaSlot} context={{ system }} />

      {deleteSystem.allowed && !isGitOpsLocked && (
        <SettingsSection
          title="Danger zone"
          tone="danger"
          description="Deleting a system removes it from every group and environment. This cannot be undone."
          action={
            <Button variant="destructive" size="sm" onClick={() => setConfirmDelete(true)}>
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
          updateSystem.mutate({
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
      <ConfirmationModal
        isOpen={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => deleteSystem.mutate({ id: system.id })}
        title="Delete system"
        message={`Delete "${system.name}"? It is removed from every group and environment.`}
        confirmText="Delete"
        variant="danger"
      />
    </div>
  );
};
