import type { SystemContact } from "@checkstack/catalog-common";

/** Contact labels that mark someone as on call ("On-call", "oncall", "On call"). */
const ON_CALL_LABEL = /\bon[\s-]?call\b/i;

/** A contact as the rail shows it. */
export interface RailContact {
  id: string;
  name: string;
  /** `mailto:` target, when the contact has an address. */
  email: string | undefined;
  label: string | null;
  onCall: boolean;
}

/**
 * Contacts for the "Owner and on-call" rail section (PLAN M10, lean v1:
 * there is no on-call model, so a contact labelled on-call stands in for
 * it). On-call contacts first, then the rest, each in their stored order.
 */
export function railContacts(contacts: readonly SystemContact[]): RailContact[] {
  const mapped = contacts.map((contact): RailContact => {
    const onCall = contact.label !== null && ON_CALL_LABEL.test(contact.label);
    if (contact.type === "user") {
      return {
        id: contact.id,
        name: contact.userName ?? contact.userEmail ?? contact.userId,
        email: contact.userEmail,
        label: contact.label,
        onCall,
      };
    }
    return {
      id: contact.id,
      name: contact.email,
      email: contact.email,
      label: contact.label,
      onCall,
    };
  });
  return [
    ...mapped.filter((contact) => contact.onCall),
    ...mapped.filter((contact) => !contact.onCall),
  ];
}
