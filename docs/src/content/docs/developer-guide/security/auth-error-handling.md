---
title: "Errors in a custom sign-in strategy"
description: "Send every failed sign-in of your auth plugin to the shared error page, with a message a user can act on."
---

A custom sign-in strategy (such as LDAP) sends every failure to one shared error page. `@checkstack/auth-backend-api` exports the helpers for it.

## The error redirect utility

`redirectToAuthError` redirects the browser to the sign-in error page (`/auth/error`), which shows your message once.

### Usage

```typescript
import { isForeignSignInRequest, redirectToAuthError } from "@checkstack/auth-backend-api";
import { extractErrorMessage } from "@checkstack/common";

// In init: served at /api/<your plugin id>/custom/login
rpc.registerHttpHandler({
  path: "/custom/login",
  handler: async (req: Request) => {
    try {
      if (isForeignSignInRequest({ request: req })) {
        return redirectToAuthError({ message: "Sign in on the Checkstack login page." });
      }

      const { username, password } = LoginSchema.parse(await req.json());

      const { allowed } = await authClient.reserveLoginAttempt({ subject: username });
      if (!allowed) return redirectToAuthError({ message: "Too many failed sign-ins. Try again later." });

      if (!(await verifyPassword(username, password))) {
        return redirectToAuthError({ message: "Username or password is not right." });
      }
      // Only a wrong password counts: give the attempt back for anything else.
      await authClient.releaseLoginAttempt({ subject: username });

      return await signIn({ username, req });
    } catch (error) {
      logger.error("Sign-in failed", { error: extractErrorMessage(error) });
      return redirectToAuthError({ message: "Sign-in failed. Try again later or contact an administrator." });
    }
  },
});
```

`signIn` stands for the success path: `upsertExternalUser`, then
`createSession`, whose cookies you copy to the response. Never write a session
cookie yourself. [Custom authentication plugins](/checkstack/developer-guide/security/custom-auth-plugins/#endpoints-available-to-auth-plugins)
shows it in full.

## `redirectToAuthError({ message, frontendUrl? })`

```ts
function redirectToAuthError(input: {
  /** A sentence for the person who signs in. The browser can read it. */
  message: string;
  /** Defaults to the `BASE_URL` environment variable. */
  frontendUrl?: string;
}): Response;
```

It answers with a 302 to `/auth/error?error=sign_in_refused`. The message is not in the address: anybody could write a link that puts their own words on your sign-in page. It travels in a cookie that lives for one minute (`SameSite=Lax`, on https also `Secure` with the `__Host-` prefix). The page reads the cookie, removes it and shows the message. After a reload the page shows a general message.

Return this response as it is. If you build your own response from it, copy the `Set-Cookie` header too.

> [!WARNING]
> The cookie is readable in the browser. Never put a secret, a token, an account name or an email address in the message.

## `isForeignSignInRequest({ request, baseUrl? })`

```ts
function isForeignSignInRequest(input: {
  request: Request;
  /** Defaults to the `BASE_URL` environment variable. */
  baseUrl?: string;
}): boolean;
```

It is true when a page of another website or subdomain sent the request. Check it first in every handler that signs a person in with a posted form, so only your own login page decides who a browser is signed in as. A script without browser headers passes. Do not use it on a callback that an identity provider posts to (SAML, OAuth): that request comes from another site by design.

## Best practices

### 1. Use messages a user can act on

Write a sentence that tells the person what to do next. The error page shows it as it is, with a **Back to sign in** button.

Never say whether an account exists: use one message for an unknown user and a wrong password.

```typescript
// ✅ Good - clear and actionable
redirectToAuthError({ message: "Username or password is not right." });

// ❌ Bad - technical jargon
redirectToAuthError({ message: "LDAP bind failed: ERR_INVALID_DN" });
```

### 2. Handle all error cases

Ensure every error path redirects to the error page:

```typescript
try {
  // ... auth logic ...
} catch (error) {
  // The log gets the reason, the user gets a fixed text. Never return JSON errors.
  logger.error("Sign-in failed", { error: extractErrorMessage(error) });
  return redirectToAuthError({ message: "Sign-in failed. Try again later or contact an administrator." });
}
```

### 3. Check registration status

For strategies that auto-create users, check if registration is allowed:

```typescript
import { AuthApi } from "@checkstack/auth-common";

// Check platform registration status
const authClient = rpcClient.forPlugin(AuthApi);
const { allowRegistration } = await authClient.getRegistrationStatus();

if (!allowRegistration) {
  return redirectToAuthError({
    message: "Registration is disabled. Please contact an administrator.",
  });
}
```

## Error page behavior

The `/auth/error` page:
- Shows the message of `redirectToAuthError` once
- Shows "Something went wrong while signing you in. Try again." for any other text in the address
- Explains the codes the platform itself sends, such as an account that waits for approval
- Offers **Back to sign in** and **Go to Home**
- Uses consistent styling with the rest of the application

## Testing

When testing your custom auth strategy:

1. **Test with invalid credentials:**
   ```bash
   curl -X POST http://localhost:3000/api/auth-acme/custom/login \
     -H "Content-Type: application/json" \
     -d '{"username":"wrong","password":"wrong"}'
   ```
   Should redirect to `/auth/error`

2. **Test with missing fields:**
   ```bash
   curl -X POST http://localhost:3000/api/auth-acme/custom/login \
     -H "Content-Type: application/json" \
     -d '{}'
   ```
   Should redirect to `/auth/error` with validation message

3. **Verify error messages are user-friendly:**
   - Navigate to the error page in a browser
   - Confirm the address contains only `error=sign_in_refused`
   - Check that messages are clear and actionable

## A complete handler

[`plugins/auth-ldap-backend/src/index.ts`](https://github.com/enyineer/checkstack/blob/main/plugins/auth-ldap-backend/src/index.ts)
is a complete sign-in handler with throttle, account linking and session.
