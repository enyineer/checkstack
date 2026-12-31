---
title: "API keys (External applications)"
description: "Create, replace, and assign Checkstack API keys for non-human clients like CI pipelines and monitoring tools."
---

External applications provide programmatic access to the Checkstack API for non-human clients like CI/CD pipelines, monitoring tools, and custom integrations. This page covers managing applications in the UI. For the wire format, methods, and examples, see [Public REST API](/checkstack/user-guide/reference/public-rest-api/).

## Overview

- **Identity type**: Applications are RBAC-controlled identities (like users), not trusted services
- **Authentication**: Bearer token via the `Authorization` header
- **Access**: Enforced by standard RBAC - applications must be assigned roles with appropriate access rules

## Creating an application

1. Open **Settings > Organization > Teams and access** and select the **Applications** tab (`/settings/access/applications`)
2. Click **New application**
3. Enter a name and optional description
4. **Copy the secret immediately** - it will never be shown again

New applications are automatically assigned the `applications` role. If your administrators gave that role permissions, you can only create an application when you hold them yourself. Assign additional roles via the inline checkboxes in the Applications table.

## Deleting an application

The secret stops working at once. Before you confirm, Checkstack lists what runs as the application, such as automations that use it as their service account. Give each of them another service account first. An automation whose service account is gone records a failed run that says so each time it is triggered.

A plugin reports its own uses through the `applicationUsageExtensionPoint` of `@checkstack/auth-backend-api`.

## Token format

Application secrets follow a structured format:

```text
ck_{applicationId}_{randomSecret}
```

- **`ck_`**: Prefix for easy identification in logs
- **`applicationId`**: UUID identifying the application
- **`randomSecret`**: Cryptographically random token

Example:

```text
ck_a1b2c3d4-e5f6-7890-abcd-ef1234567890_f8k2mN9xZpW3qR7vL5tY
```

## Replace a key

Use the **Replace secret** button on the Applications table to replace a key. The old secret stops working immediately when the new one is generated, so update consumers before replacing it.

## Team assignments

An application in a team can do what the team can, on private systems too. Use this to give a CI key or an automation's service account one team's systems instead of a role that covers everything.

1. Open **Settings > Organization > Teams and access > Teams** and open the team.
2. Under **Applications**, choose the application in **Add an application**. It has the team's access from its next request on.

You need to be allowed to manage applications and to manage the team, and the application must not be able to do more than you. A manager of the team can take an application out again with **Remove**.

Only members of all its teams (and administrators) can edit the application, replace its secret or let an automation run as it.

## Security best practices

1. **Store secrets securely** - Use environment variables or secret managers.
2. **Replace secrets periodically** - Use the **Replace secret** button in the UI.
3. **Apply least privilege** - Assign only the roles/access rules needed.
4. **Monitor usage** - Check the **Last used** column for inactive applications.
5. **Delete unused applications** - Expired keys stop working immediately.

## See also

- [Public REST API](/checkstack/user-guide/reference/public-rest-api/) - how to call Checkstack with the API key you create here.
- [Authentication strategies](/checkstack/user-guide/reference/authentication-strategies/) - human login configuration alongside machine access.
