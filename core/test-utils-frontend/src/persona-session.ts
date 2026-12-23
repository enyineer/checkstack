import { createApiRef } from "@checkstack/frontend-api";
import type { Persona } from "./persona";

/**
 * The session slice of the auth API (`auth.api`) that UI building blocks read
 * (a `Tip` reads who is signed in). Declared here by its api id, NOT imported
 * from auth-frontend: test-utils stays below the platform plugins, and the
 * registry resolves an api by id, so auth-frontend's `authApiRef` gets this
 * implementation. A test that needs more of the auth API overrides it with
 * `provideApi(authApiRef, ...)`.
 */
interface PersonaSession {
  session: { id: string; userId: string; token: string; expiresAt: Date };
  user: { id: string; email: string; name?: string };
}

export interface PersonaSessionApi {
  useSession: () => { data?: PersonaSession; isPending: boolean };
  getSession: () => Promise<{ data?: PersonaSession; error?: Error }>;
  signIn: () => Promise<{ data?: PersonaSession; error?: Error }>;
  signInWithSocial: () => Promise<void>;
  signOut: () => Promise<void>;
}

export const personaSessionApiRef = createApiRef<PersonaSessionApi>({ plugin: { pluginId: "auth" }, id: "api" });

const refused = () =>
  Promise.reject(new Error("Signing in is not available in a rendered test."));

/** A signed-in persona has a session; a guest has none. PURE. */
export function createPersonaSessionApi({
  persona,
}: {
  persona: Persona;
}): PersonaSessionApi {
  const data: PersonaSession | undefined = persona.principal.isAuthenticated
    ? {
        session: {
          id: "test-session",
          userId: "test-user",
          token: "test-token",
          expiresAt: new Date(Date.now() + 3_600_000),
        },
        user: { id: "test-user", email: "test@example.com", name: persona.name },
      }
    : undefined;
  return {
    useSession: () => ({ data, isPending: false }),
    getSession: () => Promise.resolve({ data }),
    signIn: refused,
    signInWithSocial: refused,
    signOut: () => Promise.resolve(),
  };
}
