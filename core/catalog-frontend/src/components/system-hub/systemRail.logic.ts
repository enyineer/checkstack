import type { SystemContact } from "@checkstack/catalog-common";

/** A contact as the rail shows it. */
export interface RailContact {
  id: string;
  name: string;
  /** `mailto:` target, when the contact has an address. */
  email: string | undefined;
  label: string | null;
}

/**
 * Contacts for the "Owner and contacts" rail section, each in their stored
 * order. A contact's label is free text: who is ON CALL is not read from it
 * (the on-call plugin answers that from schedules and shows it in its own
 * "On call" section of the rail).
 */
export function railContacts(contacts: readonly SystemContact[]): RailContact[] {
  return contacts.map((contact): RailContact => {
    if (contact.type === "user") {
      return {
        id: contact.id,
        name: contact.userName ?? contact.userEmail ?? contact.userId,
        email: contact.userEmail,
        label: contact.label,
      };
    }
    return {
      id: contact.id,
      name: contact.email,
      email: contact.email,
      label: contact.label,
    };
  });
}
