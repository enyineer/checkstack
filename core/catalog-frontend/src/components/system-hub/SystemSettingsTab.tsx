import React, { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import {
  ExtensionComponent,
  useApi,
  usePluginClient,
  useSlotExtensions,
} from "@checkstack/frontend-api";
import { resolveRoute, resolveText, type Gate, doneText, CHANGES_SAVED } from "@checkstack/common";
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
  DangerZone,
  DateTimeText,
  EditorSaveBar,
  FactList,
  SettingsSection,
  Subheading,
  QueryBoundary,
  scrollToEditorAnchor,
  Skeleton,
  useSaveShortcut,
  useUnsavedChangesGuard,
  type EditorSaveResult,
  standaloneLinkClass,
  cn,
} from "@checkstack/ui";
import { normalizeMetadata } from "../../utils/normalizeMetadata.logic";
import { ContactsEditor } from "../ContactsEditor";
import { SystemLinksEditor } from "../SystemLinksEditor";
import { CatalogBasicsFields } from "../CatalogBasicsFields";
import { CustomFieldsEditor } from "../CustomFieldsEditor";
import { catalogSaveError } from "../catalog-editor.logic";
import {
  catalogDraftIssues,
  catalogUpdatePayload,
  catalogFieldAnchors,
  saveSummaryLine,
  draftFromSource,
  isDraftDirty,
  type CatalogDraft,
} from "../catalog-editor-page.logic";
import { SystemAccessSection } from "./SystemAccessSection";
import { railContacts } from "./systemRail.logic";
import { useHubReadAccess } from "./hubReadGate";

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
          <SettingsSection key={extension.id} id={extension.id} title={resolveText(extension.metadata?.title ?? "")}>
            <ExtensionComponent extension={extension} context={context} />
          </SettingsSection>
        );
        const gate = extension.metadata?.gate;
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

const ABOUT_ANCHORS = catalogFieldAnchors({ prefix: "system" });

/** Scroll to and focus a field of the About editor. */
const jumpTo = (anchor: string) => scrollToEditorAnchor({ anchor, isSection: false });

/** Created / updated dates and (read-only) custom fields of a system. */
const SystemDates: React.FC<{ system: System; withMetadata: boolean }> = ({
  system,
  withMetadata,
}) => {
  const metadata = withMetadata ? normalizeMetadata(system.metadata) : [];
  return (
    <FactList
      facts={[
        { label: "Created", value: <DateTimeText value={system.createdAt} mode="datetime" /> },
        { label: "Updated", value: <DateTimeText value={system.updatedAt} mode="datetime" /> },
        ...metadata.map(({ key, displayValue }) => ({
          key: `metadata-${key}`,
          label: key,
          value: displayValue,
        })),
      ]}
    />
  );
};

/**
 * The editable About of a system: name, description and custom fields, saved
 * with ONE Save in a sticky bar that appears once something changed. This is
 * where a system is edited (the former "Edit system" dialog). The draft only
 * exists once the user edits, so until then the fields show the live record
 * (a realtime refetch never fights in-progress edits, and nothing is seeded
 * from a stale cache).
 */
function useSystemAboutEditor({ system }: { system: System }) {
  const client = usePluginClient(CatalogApi);
  const saved = draftFromSource({ source: system, mode: "edit" });
  const [edits, setEdits] = useState<CatalogDraft | null>(null);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [results, setResults] = useState<EditorSaveResult[]>([]);
  const draft = edits ?? saved;
  const dirty = edits !== null && isDraftDirty({ draft: edits, baseline: saved });
  const updateSystem = client.updateSystem.useGatedMutation({
    // A failed update is shown in the save bar.
    toast: { ok: CHANGES_SAVED },
    gateInput: { id: system.id },
  });
  // No `markSaved` after a save: the page stays open, and what was typed
  // meanwhile must stay guarded.
  useUnsavedChangesGuard({ dirty: dirty && !updateSystem.isPending });
  const issues = catalogDraftIssues({
    draft,
    anchors: ABOUT_ANCHORS,
    sections: { name: "about", fields: "about" },
  });

  const patch = (next: Partial<CatalogDraft>) =>
    setEdits((current) => ({ ...(current ?? saved), ...next }));

  const save = async () => {
    if (!dirty) return;
    setSubmitAttempted(true);
    if (issues.length > 0) {
      jumpTo(issues[0]!.anchor);
      return;
    }
    setResults([]);
    try {
      // Ownership is create-only: an edit never carries teamId.
      await updateSystem.mutateAsync({
        id: system.id,
        data: catalogUpdatePayload({ draft, source: system }),
      });
      // What was typed while the save ran was not sent: it stays an open edit.
      setEdits((current) => (current === edits ? null : current));
      setSubmitAttempted(false);
    } catch (error) {
      const failure = catalogSaveError({ error, fallback: "Could not save the system." });
      setResults([
        {
          key: "system",
          label: "System",
          ok: false,
          message: "team" in failure ? failure.team : failure.form,
        },
      ]);
    }
  };
  const discard = () => {
    setEdits(null);
    setSubmitAttempted(false);
    setResults([]);
  };

  return {
    allowed: updateSystem.allowed,
    draft,
    dirty,
    issues,
    results,
    saving: updateSystem.isPending,
    submitAttempted,
    patch,
    save,
    discard,
    jumpTo,
  };
}

type SystemAboutEditor = ReturnType<typeof useSystemAboutEditor>;

/** The About section's fields for a manager. */
const SystemAboutFields: React.FC<{ about: SystemAboutEditor }> = ({ about }) => {
  const errorOf = (anchor: string) =>
    about.submitAttempted
      ? about.issues.find((issue) => issue.anchor === anchor)?.message
      : undefined;
  return (
    <div className="space-y-4">
      <CatalogBasicsFields
        anchors={ABOUT_ANCHORS}
        prefix="system"
        draft={about.draft}
        onChange={about.patch}
        nameError={errorOf(ABOUT_ANCHORS.name)}
        namePlaceholder="e.g. Payments API"
        descriptionPlaceholder="Describe what this system does..."
      />
      <div className="space-y-2">
        <Subheading headingLevel={3}>Custom fields</Subheading>
        <p className="text-xs text-muted-foreground">
          Details such as an owner or a base URL. Use them in
          health-check settings so one check works for many systems.
        </p>
        <CustomFieldsEditor
          id={ABOUT_ANCHORS.fields}
          fields={about.draft.fields}
          onChange={(fields) => about.patch({ fields })}
          scope="system"
          error={errorOf(ABOUT_ANCHORS.fields)}
        />
      </div>
    </div>
  );
};

/**
 * The hub's Settings tab: everything ABOUT the system, read-only for viewers
 * and editable inline for managers (no dialogs). It is THE system editor:
 * "Edit" anywhere in the app links here. About (name, description, custom
 * fields) saves with one Save; contacts, links, team access, notifications
 * and plugin sections (`SystemSettingsSectionsSlot`, e.g. Assistant memory)
 * apply at once; then groups and a danger zone. GitOps-managed systems are locked for editing.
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
  const canEdit = canManageSystem && !isGitOpsLocked;
  const about = useSystemAboutEditor({ system });
  const canEditAbout = about.allowed && !isGitOpsLocked;
  useSaveShortcut({ onSave: () => void about.save(), pending: about.saving, enabled: canEditAbout });
  const deleteSystem = client.deleteSystem.useGatedMutation({
    toast: { ok: doneText({ thing: "System", done: "deleted" }), fail: "Could not delete the system" },
    gateInput: { id: system.id },
    onSuccess: () => {
      void navigate(resolveRoute(catalogRoutes.routes.home));
    },
  });

  // Gate-fused: contacts need a signed-in caller (`authenticated`), so a
  // guest never calls it and sees no Contacts section. Each section renders
  // its "none" line only for a READY empty list; a failure shows the error.
  const contactsRead = client.listSystemContacts.useGatedQuery({
    systemId: system.id,
  });
  const linksRead = client.listSystemLinks.useGatedQuery({ systemId: system.id });
  const groupsRead = client.listSystemGroups.useGatedQuery({ systemId: system.id });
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
        id="about"
        title="About"
        description={
          canEditAbout
            ? "Name, description and custom fields. Changes are saved with the Save bar that appears at the bottom."
            : undefined
        }
      >
        {canEditAbout ? (
          <>
            <SystemAboutFields about={about} />
            <div className="pt-4">
              <SystemDates system={system} withMetadata={false} />
            </div>
          </>
        ) : (
          <>
            <p className="text-sm text-foreground">
              {system.description || "No description provided"}
            </p>
            <SystemDates system={system} withMetadata />
          </>
        )}
      </SettingsSection>

      {contactsRead.state !== "denied" && (
      <SettingsSection id="contacts" title="Contacts" description="People and mailboxes to reach about this system.">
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
                  <a href={`mailto:${contact.email}`} className={standaloneLinkClass}>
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
      <SettingsSection id="links" title="Links" description="Runbooks, boards and dashboards for this system.">
        {canEdit ? (
          <SystemLinksEditor systemId={system.id} />
        ) : (
          <QueryBoundary
            query={linksRead}
            resource="links"
            loading={<Skeleton className="h-4 w-1/2" />}
            empty={<p className="text-sm text-muted-foreground">No links yet</p>}
          >
            {(links) => (
          <ul className="space-y-1 text-sm">
            {links.map((link) => (
              <li key={link.id}>
                <a
                  href={safeLinkHref(link.url)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={standaloneLinkClass}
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
      <SettingsSection id="groups" title="Groups">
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
        {canEdit && (
          <Link
            to={resolveRoute(catalogRoutes.routes.groups)}
            className={cn(standaloneLinkClass, "text-sm")}
          >
            Change groups
          </Link>
        )}
      </SettingsSection>
      )}

      {session && (
        <SettingsSection
          id="access"
          title="Who can manage this"
          description="The teams that look after this system, and what they can do."
        >
          <SystemAccessSection
            system={system}
            canManageSystem={canManageSystem}
          />
        </SettingsSection>
      )}

      <ContributedSections context={sectionContext} />

      {deleteSystem.allowed && !isGitOpsLocked && (
        <DangerZone
          description="Deleting a system removes it from every group and environment. This cannot be undone."
          actionLabel="Delete system"
          confirm={{
            type: "system",
            name: system.name,
            loses: "It is taken out of every group and environment.",
          }}
          onConfirm={() => deleteSystem.mutate({ id: system.id })}
          pending={deleteSystem.isPending}
        />
      )}

      {canEditAbout && (about.dirty || about.results.length > 0) && (
        <EditorSaveBar
          mode="edit"
          summary={[
            saveSummaryLine({ mode: "update", noun: "system", name: about.draft.name, fields: about.draft.fields }),
          ]}
          issues={about.issues}
          dirty={about.dirty}
          pending={about.saving}
          results={about.results}
          onSave={() => void about.save()}
          onDiscard={about.discard}
          onJump={about.jumpTo}
        />
      )}
    </div>
  );
};
