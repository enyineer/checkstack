import type { NotificationContactResolution } from "@checkstack/notification-backend-api";

/** Values that are never a real address, whatever produced them. */
const PLACEHOLDER_CONTACTS = new Set(["undefined", "null", "nan", "[object object]"]);

/**
 * Turn a raw stored value into a contact string, or `undefined` when it is not
 * one. A missing, empty or non-scalar value is never stringified: `String(x)`
 * of a missing field is the literal "undefined", which a strategy would then
 * happily send to.
 */
export function toUsableContact(value: unknown): string | undefined {
  let text: string | undefined;
  if (typeof value === "string") text = value.trim();
  else if (typeof value === "number" && Number.isFinite(value)) {
    text = String(value);
  } else if (typeof value === "bigint") text = value.toString();
  if (!text) return undefined;
  if (PLACEHOLDER_CONTACTS.has(text.toLowerCase())) return undefined;
  return text;
}

/**
 * Resolve the address a strategy delivers to, from its `contactResolution`.
 * Returns `undefined` when the user has no usable contact for this channel,
 * so the caller skips the channel instead of sending to garbage. A `custom`
 * resolution is the channel's own: whatever it returns is cleaned the same way
 * (a placeholder or empty value is not a contact).
 */
export async function resolveContact({
  strategy,
  userId,
  userEmail,
  userDisplayName,
  userPreference,
}: {
  strategy: { contactResolution: NotificationContactResolution };
  userId: string;
  userEmail?: string | null;
  userDisplayName?: string | null;
  userPreference?: {
    externalId?: string | null;
    userConfig?: Record<string, unknown> | null;
  } | null;
}): Promise<string | undefined> {
  const resolution = strategy.contactResolution;

  switch (resolution.type) {
    case "auth-email": {
      return toUsableContact(userEmail);
    }
    case "oauth-link": {
      return toUsableContact(userPreference?.externalId);
    }
    case "user-config": {
      const configured = toUsableContact(
        userPreference?.userConfig?.[resolution.field],
      );
      if (configured) return configured;
      // The strategy can still reach the user without the field (it derives
      // the address from the email), so a user who never saved settings for
      // it is not skipped.
      return resolution.fallbackToEmail ? toUsableContact(userEmail) : undefined;
    }
    case "identity": {
      // A proven personal address, resolved by the identity service
      // (`contactsFor`); never derived from stored settings here.
      return undefined;
    }
    case "custom": {
      return toUsableContact(
        await resolution.resolve({
          user: { userId, email: userEmail, displayName: userDisplayName },
          preference: userPreference
            ? {
                externalId: userPreference.externalId ?? null,
                userConfig: userPreference.userConfig ?? null,
              }
            : undefined,
        }),
      );
    }
    default: {
      const unknown: never = resolution;
      throw new Error(
        `Unknown contact resolution type: ${JSON.stringify(unknown)}`,
      );
    }
  }
}
