/**
 * The query key of "does the signed-in user have a password (credential)
 * account". Under the auth plugin's key, so an auth mutation (setting or
 * changing a password) invalidates it with the rest of the plugin's reads.
 */
export function credentialAccountQueryKey({
  userId,
}: {
  userId: string | undefined;
}): readonly unknown[] {
  return [["auth"], "credentialAccount", userId ?? ""];
}
