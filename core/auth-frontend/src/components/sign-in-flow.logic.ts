import { htmlInputTypeOf, type AuthClientFlow } from "@checkstack/auth-common";
import type { EnabledAuthStrategy } from "../api";

/**
 * What the login and register pages do with the enabled sign-in methods. The
 * split is decided by the declared `kind` and `clientFlow`, never by a
 * strategy id, so a method a plugin adds needs no change here.
 */

/** The email and password method (rendered as the page's own form), and every other method. */
export function splitStrategies({
  strategies,
}: {
  strategies: readonly EnabledAuthStrategy[];
}): {
  password: EnabledAuthStrategy | undefined;
  providers: EnabledAuthStrategy[];
} {
  return {
    password: strategies.find((s) => s.kind === "local-credential"),
    providers: strategies.filter((s) => s.kind !== "local-credential"),
  };
}

/** What clicking a provider button does. */
export type ProviderAction =
  | { kind: "oauth" }
  | { kind: "redirect"; target: string }
  | { kind: "form" }
  | { kind: "custom"; slot: string; target?: string }
  /** A flow this frontend does not know (a newer backend): shown disabled. */
  | { kind: "unavailable" };

export function providerActionOf({
  flow,
}: {
  flow: AuthClientFlow | undefined;
}): ProviderAction {
  // A flow `type` this build does not know arrives as a string at runtime.
  switch (flow?.type) {
    case "oauth": {
      return { kind: "oauth" };
    }
    case "redirect": {
      return { kind: "redirect", target: flow.target };
    }
    case "form": {
      return { kind: "form" };
    }
    case "custom": {
      return { kind: "custom", slot: flow.slot, target: flow.target };
    }
    default: {
      return { kind: "unavailable" };
    }
  }
}

/** The methods the register page offers as one-click sign-up (OAuth redirects). */
export function oauthStrategies({
  strategies,
}: {
  strategies: readonly EnabledAuthStrategy[];
}): EnabledAuthStrategy[] {
  return strategies.filter((s) => s.clientFlow?.type === "oauth");
}

/** The HTML attributes of one field of a `form` flow. */
export function formFieldProps({
  field,
}: {
  field: Extract<AuthClientFlow, { type: "form" }>["fields"][number];
}): {
  type: string;
  required: boolean;
  autoComplete: string | undefined;
  placeholder: string | undefined;
} {
  return {
    type: htmlInputTypeOf({ fieldType: field.type }),
    required: field.required ?? true,
    autoComplete: field.autocomplete,
    placeholder: field.placeholder,
  };
}
