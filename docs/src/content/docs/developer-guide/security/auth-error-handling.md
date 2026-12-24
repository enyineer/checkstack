---
title: "Errors in a custom sign-in strategy"
description: "Send every failed sign-in of your auth plugin to the shared error page, with a message a user can act on."
---

A custom sign-in strategy (such as LDAP) sends every failure to one shared error page. `@checkstack/auth-backend-api` exports the helpers for it.

## The error redirect utility

The `redirectToAuthError` utility ensures all authentication errors are handled consistently by redirecting users to `/auth/error` with properly encoded error messages.

### Usage

```typescript
import { redirectToAuthError } from "@checkstack/auth-backend-api";
import { extractErrorMessage } from "@checkstack/common";

// In init: served at /api/<your plugin id>/custom/login
rpc.registerHttpHandler({
  path: "/custom/login",
  handler: async (req: Request) => {
    try {
      const { username, password } = LoginSchema.parse(await req.json());

      const { allowed } = await authClient.checkLoginThrottle({ subject: username });
      if (!allowed) return redirectToAuthError({ message: "Too many failed sign-ins. Try again later." });

      if (!(await verifyPassword(username, password))) {
        await authClient.recordLoginFailure({ subject: username });
        return redirectToAuthError({ message: "Username or password is not right." });
      }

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

## Available functions

### `redirectToAuthError({ message, frontendUrl? })`

Creates an HTTP redirect response to the auth error page.

**Parameters:**
- `message` (string): User-friendly error message  
- `frontendUrl` (string, optional): Frontend base URL (defaults to `BASE_URL` env var)

**Returns:** `Response` - HTTP 302 redirect to `/auth/error`

**Example:**
```typescript
return redirectToAuthError({ message: "Username or password is not right." });
// Redirects to: http://localhost:5173/auth/error?error=Username_or_password_is_not_right.
```

### `buildAuthErrorUrl({ message, frontendUrl? })`

Builds the error page URL without creating a redirect response.

**Parameters:**
- `message` (string): User-friendly error message
- `frontendUrl` (string, optional): Frontend base URL

**Returns:** `string` - Full URL to error page

**Example:**
```typescript
const errorUrl = buildAuthErrorUrl({ message: "Session expired" });
// Returns: "http://localhost:5173/auth/error?error=Session_expired"
```

### `encodeAuthError({ message })`

Encodes error messages for URL transmission (replaces spaces with underscores, following better-auth convention).

**Parameters:**
- `message` (string): Error message to encode

**Returns:** `string` - Encoded message

**Example:**
```typescript
const encoded = encodeAuthError({ message: "Your session has ended." });
// Returns: "Your_session_has_ended."
```

## Best practices

### 1. Use messages a user can act on

Write a sentence that starts with a capital letter. The error page shows it as it is, with a **Back to sign in** button. A value that looks like a code (`state_mismatch`) helps nobody, so the page shows "Something went wrong while signing you in. Try again." instead.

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
- Decodes underscore-encoded messages (converts `_` back to spaces)
- Explains the codes the platform itself sends, such as an account that waits for approval
- Offers **Try again** and **Go home**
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
   - Confirm underscores are converted to spaces
   - Check that messages are clear and actionable

## A complete handler

[`plugins/auth-ldap-backend/src/index.ts`](https://github.com/enyineer/checkstack/blob/main/plugins/auth-ldap-backend/src/index.ts)
is a complete sign-in handler with throttle, account linking and session.
