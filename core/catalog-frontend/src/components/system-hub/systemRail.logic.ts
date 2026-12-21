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

/** What the "Owner and contacts" section says about the owning team. */
export type OwnerLineState =
  /** The team read is denied: say nothing (an unreadable owner is not "no owner"). */
  | "hidden"
  | "loading"
  /** The read answered and a team (or a team grant) exists: show its phrase. */
  | "owned"
  /** The read answered and no team looks after it: the one case that may say so. */
  | "unowned"
  /** The read was allowed but returned nothing usable (failed): no claim either way. */
  | "unavailable";

/**
 * Whether the rail may claim "No team looks after this system". Only a
 * SUCCESSFUL read that found no team says so; a denied, loading or failed read
 * never shows an empty-owner claim (a team-scoped viewer who cannot read teams
 * would otherwise be told a team-owned system has no team).
 */
export function ownerLineState({
  canReadTeams,
  loading,
  hasOwnership,
  hasOwnerPhrase,
}: {
  canReadTeams: boolean;
  loading: boolean;
  hasOwnership: boolean;
  hasOwnerPhrase: boolean;
}): OwnerLineState {
  if (!canReadTeams) return "hidden";
  if (loading) return "loading";
  if (!hasOwnership) return "unavailable";
  return hasOwnerPhrase ? "owned" : "unowned";
}
