import { z } from "zod";
import { resolveText, type Text } from "@checkstack/common";

/**
 * How a sign-in method collects the person's input in the browser. The ONE
 * definition: the backend contract (`@checkstack/auth-backend-api`) declares a
 * strategy's flow with it (labels are `Text`), `getEnabledStrategies` serves it
 * (labels resolved to strings) and the frontend renders it. Nothing mirrors it.
 *
 * Open on purpose: a field `type` is a string ({@link KNOWN_AUTH_FIELD_TYPES}
 * are the ones the login page renders natively, anything else falls back to a
 * text input), and the `custom` flow hands the whole interaction (passkey,
 * device code, magic link, an OTP step) to a frontend extension-slot filler the
 * contributing plugin ships, so a new kind of sign-in never needs a core edit.
 * A frontend that meets a flow `type` it does not know shows the method as
 * unavailable instead of crashing.
 */

/**
 * Field types the login page renders with a dedicated control.
 *
 * @public A sign-in method picks the type of its form fields from it.
 */
export const KNOWN_AUTH_FIELD_TYPES = [
  "text",
  "password",
  "email",
  "otp",
  "tel",
  "url",
  "number",
] as const;

/** One input of a `form` flow. `T` is `Text` on the backend, `string` on the wire. */
export interface AuthFormField<T extends Text | string = string> {
  name: string;
  label: T;
  /** Open: see {@link KNOWN_AUTH_FIELD_TYPES}; an unknown type renders as text. */
  type: string;
  placeholder?: T;
  description?: T;
  /** HTML `autocomplete` token (`"username"`, `"current-password"`, `"one-time-code"`). */
  autocomplete?: string;
  /** Defaults to true. */
  required?: boolean;
}

/**
 * The interaction pattern of a sign-in method. `T` is `Text` in a strategy
 * definition and `string` once served.
 */
export type AuthClientFlow<T extends Text | string = string> =
  /**
   * Redirects through the identity provider via better-auth's
   * `signIn.social({ provider: <strategy id> })`. A built-in provider and a
   * plugin-described generic OAuth / OIDC provider both start this way. The
   * platform derives the flow from the strategy's `oauth` definition; a
   * strategy does not declare it.
   */
  | { type: "oauth" }
  /** Navigates the browser to a URL the strategy serves (SAML). */
  | { type: "redirect"; target: string }
  /** Collects fields and POSTs them as JSON to `target` (LDAP). */
  | {
      type: "form";
      target: string;
      fields: AuthFormField<T>[];
      submitLabel?: T;
    }
  /**
   * Rendered by a frontend extension-slot filler the strategy's own frontend
   * plugin contributes to `slot`. `target` is passed through to it.
   */
  | { type: "custom"; slot: string; target?: string };

const fieldSchema = z.object({
  name: z.string().min(1).max(100),
  label: z.string().max(200),
  type: z.string().min(1).max(50),
  placeholder: z.string().max(200).optional(),
  description: z.string().max(500).optional(),
  autocomplete: z.string().max(100).optional(),
  required: z.boolean().optional(),
});

/** The served form of a flow (every label resolved to a string). */
export const authClientFlowSchema: z.ZodType<AuthClientFlow> =
  z.discriminatedUnion("type", [
    z.object({ type: z.literal("oauth") }),
    z.object({ type: z.literal("redirect"), target: z.string().max(2000) }),
    z.object({
      type: z.literal("form"),
      target: z.string().max(2000),
      fields: z.array(fieldSchema).max(20),
      submitLabel: z.string().max(100).optional(),
    }),
    z.object({
      type: z.literal("custom"),
      slot: z.string().min(1).max(200),
      target: z.string().max(2000).optional(),
    }),
  ]);

/** Resolve every `Text` of a flow to the string form the API serves. */
export function resolveAuthClientFlow({
  flow,
}: {
  flow: AuthClientFlow<Text>;
}): AuthClientFlow {
  if (flow.type !== "form") return flow;
  const fields: AuthFormField[] = flow.fields.map((field) => ({
    name: field.name,
    label: resolveText(field.label),
    type: field.type,
    ...(field.placeholder === undefined
      ? {}
      : { placeholder: resolveText(field.placeholder) }),
    ...(field.description === undefined
      ? {}
      : { description: resolveText(field.description) }),
    ...(field.autocomplete === undefined
      ? {}
      : { autocomplete: field.autocomplete }),
    ...(field.required === undefined ? {} : { required: field.required }),
  }));
  return {
    type: "form",
    target: flow.target,
    fields,
    ...(flow.submitLabel === undefined
      ? {}
      : { submitLabel: resolveText(flow.submitLabel) }),
  };
}

/** The HTML input `type` for a field `type` (an unknown type is text). */
export function htmlInputTypeOf({ fieldType }: { fieldType: string }): string {
  switch (fieldType) {
    case "password":
    case "email":
    case "tel":
    case "url":
    case "number": {
      return fieldType;
    }
    default: {
      return "text";
    }
  }
}
