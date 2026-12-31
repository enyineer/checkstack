import { pluginMetadata } from "@checkstack/auth-common";
import { createApiRef, type AccessFailure } from "@checkstack/frontend-api";
import type {
  AuthStrategyDto,
  EnabledAuthStrategyDto,
} from "@checkstack/auth-common";
import { useSessionContext } from "./lib/SessionProvider";

// Types for better-auth entities
export interface AuthUser {
  id: string;
  email: string;
  name?: string;
  image?: string;
  /** Set on admin user lists (`auth.getUsers`). */
  emailVerified?: boolean;
  /** Invited by an admin and not signed in yet (`auth.getUsers`). */
  invitedPending?: boolean;
  /** An administrator disabled the account (`auth.getUsers`). */
  disabled?: boolean;
}

export interface AuthSession {
  session: {
    id: string;
    userId: string;
    token: string;
    expiresAt: Date;
  };
  user: AuthUser;
}

export interface Role {
  id: string;
  name: string;
  description?: string | null;
  isSystem?: boolean;
  isAssignable?: boolean; // False for anonymous role - not assignable to users
  /** `preset` roles are built in and read-only; `custom` and `anonymous` are editable. */
  kind?: "preset" | "custom" | "anonymous";
  accessRules?: string[];
}

export interface AccessRuleEntry {
  id: string;
  description?: string;
  /**
   * Whether an anonymous caller can actually use this rule (a public endpoint
   * requires it). When false, granting it to the anonymous role is inert, so the
   * role editor disables it for that role.
   */
  anonymousUsable?: boolean;
}

/**
 * A sign-in strategy as the admin pages read it. The shape is the API's own
 * (`auth-common`), never mirrored here.
 */
export type AuthStrategy = AuthStrategyDto;

/** An enabled sign-in method as the login page reads it. */
export type EnabledAuthStrategy = EnabledAuthStrategyDto;

export type { AuthClientFlow } from "@checkstack/auth-common";

/**
 * AuthApi provides better-auth client methods for authentication.
 * For RPC calls (including getEnabledStrategies, user/role/strategy management), use:
 *   const authClient = rpcApiRef.forPlugin<AuthClient>("auth");
 */
export interface AuthApi {
  // Better-auth methods (not RPC)
  signIn(
    email: string,
    password: string
  ): Promise<{ data?: AuthSession; error?: Error }>;
  signInWithSocial(provider: string): Promise<void>;
  signOut(): Promise<void>;
  getSession(): Promise<{ data?: AuthSession; error?: Error }>;
  /**
   * Who is signed in. `isPending` stays true until the server has ANSWERED: a
   * failed request is reported as `failure` and never as "signed out".
   */
  useSession(): {
    data?: AuthSession;
    isPending: boolean;
    failure?: AccessFailure;
  };
}

export const authApiRef = createApiRef<AuthApi>({ plugin: pluginMetadata, id: "api" });

/**
 * A safe, inert default implementation registered by the host BEFORE the auth
 * plugin loads, so shell chrome that reads `authApiRef` (e.g. the sidebar's
 * `useAccessRules`) renders in a logged-out / pending state instead of throwing
 * "No implementation found". The real auth plugin OVERRIDES this when it
 * registers (last-write-wins in the API registry), so the shell can paint before
 * plugins finish loading.
 *
 * `useSession` reads the SAME `SessionProvider` context as the real
 * implementation (`useSessionContext`) - it must call the identical hooks, since
 * the API registry swaps this default for the real one mid-load and shell
 * components (sidebar, help menu) that call `authApi.useSession()` would
 * otherwise change their hook count across the swap ("Rendered fewer/more hooks
 * than expected"). The provider is mounted at the app root and defaults to
 * `{ isPending: true }`, so access-gated UI still stays hidden until the session
 * resolves.
 */
export const defaultAuthApi: AuthApi = {
  signIn: async () => ({ error: new Error("Auth not initialized") }),
  signInWithSocial: async () => {},
  signOut: async () => {},
  getSession: async () => ({ data: undefined }),
  useSession: () => useSessionContext(),
};
