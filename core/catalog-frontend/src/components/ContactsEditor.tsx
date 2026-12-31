import React, { useState } from "react";
import {
  Button,
  DeleteIconButton,
  FormError,
  Input,
  Label,
  LoadingSpinner,
  Panel,
  QueryErrorState,
  ResourcePicker,
  Tabs,
  TabPanel,
} from "@checkstack/ui";
import {
  usePluginClient,
  useApi,
  accessApiRef,
  readyData,
} from "@checkstack/frontend-api";
import { CatalogApi, type SystemContact } from "@checkstack/catalog-common";
import { AuthApi, authAccess } from "@checkstack/auth-common";
import { User, Mail, Plus } from "lucide-react";
import { userFacingErrorText, doneText } from "@checkstack/common";
import {
  contactFormErrors,
  pageOfUsers,
  USER_PAGE_SIZE,
} from "./contact-email.logic";

interface ContactsEditorProps {
  systemId: string;
}

export const ContactsEditor: React.FC<ContactsEditorProps> = ({ systemId }) => {
  const catalogClient = usePluginClient(CatalogApi);
  const authClient = usePluginClient(AuthApi);
  const accessApi = useApi(accessApiRef);

  // Check if user can search users
  const { allowed: canSearchUsers, loading: accessLoading } =
    accessApi.useAccess(authAccess.users.read);

  // Form state
  const [selectedUserId, setSelectedUserId] = useState("");
  const [mailboxEmail, setMailboxEmail] = useState("");
  const [label, setLabel] = useState("");
  const [activeTab, setActiveTab] = useState("mailbox");
  // Inline errors (never toast-only): revealed once the person tries to add.
  const [attempted, setAttempted] = useState<"user" | "mailbox" | undefined>();

  // Update active tab when permission loading completes
  React.useEffect(() => {
    if (!accessLoading && canSearchUsers) {
      setActiveTab("user");
    }
  }, [accessLoading, canSearchUsers]);

  // Fetch existing contacts
  const contactsRead = catalogClient.listSystemContacts.useGatedQuery({
    systemId,
  });
  // The list renders only from a ready read; a failure shows an error below
  // (never an empty list), so this fallback only feeds the picker's exclusions.
  const contacts: SystemContact[] = readyData(contactsRead) ?? [];
  const contactsLoading = contactsRead.state === "loading";

  // Add contact mutation. A failure is shown inline under the add button.
  const addContactMutation = catalogClient.addSystemContact.useMutation({
    toast: { ok: doneText({ thing: "Contact", done: "added" }) },
    onSuccess: () => {
      setSelectedUserId("");
      setMailboxEmail("");
      setLabel("");
      setAttempted(undefined);
    },
  });

  // Remove contact mutation
  const removeContactMutation = catalogClient.removeSystemContact.useMutation({
    toast: { ok: doneText({ thing: "Contact", done: "removed" }), fail: "Could not remove the contact" },
  });

  const formErrors = contactFormErrors({
    userId: selectedUserId,
    email: mailboxEmail,
  });
  const userError = attempted === "user" ? formErrors.user : undefined;
  const emailError = attempted === "mailbox" ? formErrors.email : undefined;
  const addError = addContactMutation.error
    ? userFacingErrorText({
        error: addContactMutation.error,
        fallback: "Could not add the contact.",
      })
    : undefined;

  const handleAddUserContact = () => {
    setAttempted("user");
    if (formErrors.user) return;

    addContactMutation.mutate({
      systemId,
      type: "user",
      userId: selectedUserId,
      label: label.trim() || undefined,
    });
  };

  const handleAddMailboxContact = () => {
    setAttempted("mailbox");
    if (formErrors.email) return;

    addContactMutation.mutate({
      systemId,
      type: "mailbox",
      email: mailboxEmail.trim(),
      label: label.trim() || undefined,
    });
  };

  const handleRemoveContact = (contactId: string) => {
    removeContactMutation.mutate({ id: contactId, systemId });
  };

  // Users already on this system are never offered again.
  const existingUserIds = new Set(
    contacts
      .filter((c): c is SystemContact & { type: "user" } => c.type === "user")
      .map((c) => c.userId),
  );
  const existingKey = [...existingUserIds].toSorted().join(" ");

  // Searchable user picker: the directory is searched on the server a page at
  // a time (never loaded whole), and a picked user's label is remembered for
  // display.
  const pickedNames = React.useRef(new Map<string, string>());
  const searchUsers = React.useCallback(
    async ({ query, offset }: { query: string; offset: number }) => {
      const users = await authClient.getUsers.call({
        query: query || undefined,
        limit: Math.min(offset + USER_PAGE_SIZE + 1 + existingUserIds.size, 500),
      });
      const page = pageOfUsers({ users, excludeIds: existingUserIds, offset });
      for (const item of page.items) pickedNames.current.set(item.id, item.name);
      return page;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the id list, not the Set identity
    [authClient, existingKey],
  );
  const resolvePickedUsers = React.useCallback(
    async (ids: string[]) =>
      ids.map((id) => ({
        id,
        name: pickedNames.current.get(id) ?? null,
        accessible: true,
      })),
    [],
  );

  // Build tab items
  const tabItems = [];
  if (canSearchUsers) {
    tabItems.push({ id: "user", label: "Add user" });
  }
  tabItems.push({ id: "mailbox", label: "Add mailbox" });

  if (contactsLoading || accessLoading) {
    return (
      <div className="flex justify-center py-4">
        <LoadingSpinner />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* No own heading: the editor is hosted by the "Manage contacts"
          dialog, whose DialogTitle already names the surface. */}

      {contactsRead.state === "error" && (
        <QueryErrorState
          error={contactsRead.error}
          resource="contacts"
          onRetry={() => void contactsRead.refetch()}
        />
      )}

      {/* Existing Contacts List */}
      {contacts.length > 0 && (
        <div className="border rounded-lg divide-y bg-card">
          {contacts.map((contact) => (
            <div
              key={contact.id}
              className="flex items-center justify-between p-3"
            >
              <div className="flex items-center gap-2">
                {contact.type === "user" ? (
                  <User className="h-4 w-4 text-muted-foreground" />
                ) : (
                  <Mail className="h-4 w-4 text-muted-foreground" />
                )}
                <div>
                  <span className="text-sm">
                    {contact.type === "user"
                      ? (contact.userName ?? "Unknown user")
                      : contact.email}
                  </span>
                  {contact.label && (
                    <span className="text-xs text-muted-foreground ml-2">
                      ({contact.label})
                    </span>
                  )}
                </div>
              </div>
              <DeleteIconButton
                label={`Remove ${
                  contact.type === "user"
                    ? (contact.userName ?? "Unknown user")
                    : contact.email
                }`}
                onClick={() => handleRemoveContact(contact.id)}
                disabled={removeContactMutation.isPending}
              />
            </div>
          ))}
        </div>
      )}

      {contacts.length === 0 && (
        <p className="text-sm text-muted-foreground">
          No contacts assigned yet
        </p>
      )}

      {/* Add Contact Section */}
      <Panel padding="lg" className="space-y-4">
        <Tabs
          items={tabItems}
          value={activeTab}
          onValueChange={setActiveTab}
        />

        {canSearchUsers && (
          <TabPanel id="user" activeTab={activeTab} className="space-y-3 pt-3">
            <div className="space-y-2">
              <Label htmlFor="user-select" required>
                User
              </Label>
              <ResourcePicker
                id="user-select"
                noun="user"
                value={selectedUserId || null}
                onValueChange={(next) =>
                  setSelectedUserId(typeof next === "string" ? next : "")
                }
                search={searchUsers}
                resolveSelected={resolvePickedUsers}
                invalid={Boolean(userError)}
                ariaDescribedBy={userError ? "user-select-error" : undefined}
              />
              <FormError id="user-select-error">{userError}</FormError>
            </div>
            <div className="space-y-2">
              <Label htmlFor="user-label" optional>Label</Label>
              <Input
                id="user-label"
                placeholder="e.g., Primary, On-Call"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
              />
            </div>
            <Button
              onClick={handleAddUserContact}
              disabled={addContactMutation.isPending}
              size="sm"
            >
              <Plus className="h-4 w-4 mr-1" />
              Add user contact
            </Button>
          </TabPanel>
        )}

        <TabPanel id="mailbox" activeTab={activeTab} className="space-y-3 pt-3">
          <div className="space-y-2">
            <Label htmlFor="mailbox-email" required>
              Email address
            </Label>
            <Input
              id="mailbox-email"
              type="email"
              placeholder="team@example.com"
              value={mailboxEmail}
              onChange={(e) => setMailboxEmail(e.target.value)}
              aria-invalid={emailError ? true : undefined}
              aria-describedby={emailError ? "mailbox-email-error" : undefined}
            />
            <FormError id="mailbox-email-error">{emailError}</FormError>
          </div>
          <div className="space-y-2">
            <Label htmlFor="mailbox-label" optional>Label</Label>
            <Input
              id="mailbox-label"
              placeholder="e.g., Support, Escalation"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
          </div>
          <Button
            onClick={handleAddMailboxContact}
            disabled={addContactMutation.isPending}
            size="sm"
          >
            <Plus className="h-4 w-4 mr-1" />
            Add mailbox contact
          </Button>
        </TabPanel>
        <FormError>{addError}</FormError>
      </Panel>
    </div>
  );
};
