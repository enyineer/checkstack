import { isDelegatedCaller, type AuthService } from "@checkstack/backend-api";

/**
 * Who links a channel or an identity in an OAuth callback. Linking changes where
 * a person is reached, so it needs their own session: an access token or a
 * connected app counts as nobody.
 */
export function createLinkingUserReader({
  auth,
}: {
  auth: Pick<AuthService, "authenticate">;
}): (req: Request) => Promise<string | undefined> {
  return async (req) => {
    const principal = await auth.authenticate(req);
    return principal && "id" in principal && !isDelegatedCaller(principal)
      ? principal.id
      : undefined;
  };
}
