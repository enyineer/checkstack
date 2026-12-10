---
title: "Packages vs Plugins Architecture"
description: "This document explains the distinction between packages and plugins in the Checkstack monorepo."
---


This document explains the distinction between **packages** and **plugins** in the Checkstack monorepo.

## Overview

The Checkstack platform uses a two-tier architecture for code organization:

| Directory | Purpose | Examples |
|-----------|---------|----------|
| `core/` | Essential platform components that cannot be removed | Auth, Catalog, Queue, Notifications |
| `plugins/` | Replaceable providers and strategies | Auth providers (GitHub, LDAP), Queue backends (BullMQ) |

## Decision Criteria

Use this guide when deciding where to place new code:

### Create in `core/` when:

- ✅ The platform **depends on this functionality** to operate
- ✅ It provides **core infrastructure** (auth, storage, messaging)
- ✅ It defines **shared contracts** that other components depend on
- ✅ It **cannot be swapped** for an alternative at runtime
- ✅ Removing it would **break the platform**

**Examples:**
- `auth-*`: Authentication is fundamental
- `catalog-*`: Entity management is core to the platform
- `queue-*`: Job queue abstraction layer
- `notification-*`: Platform notifications
- `healthcheck-*`: Platform health monitoring
- `theme-*`: UI theming infrastructure

### Create in `plugins/` when:

- ✅ It's a **provider** or **strategy** implementation
- ✅ It can be **swapped** for an alternative
- ✅ Multiple **implementations can coexist**
- ✅ It's **optional** - platform works without it (with alternatives)
- ✅ It follows a **plugin interface** defined in a package

**Examples:**
- `auth-github-backend`: One of many auth providers
- `auth-ldap-backend`: Alternative auth provider
- `queue-bullmq-backend`: One queue implementation
- `queue-memory-backend`: Alternative queue implementation
- `healthcheck-http-backend`: One health check strategy

## Package Naming Conventions

| Type | Backend | Common (Shared) | Frontend |
|------|---------|-----------------|----------|
| **Package** | `core/{name}-backend` | `core/{name}-common` | `core/{name}-frontend` |
| **Plugin** | `plugins/{name}-backend` | `plugins/{name}-common` | `plugins/{name}-frontend` |

## Architecture Diagram

```text
core/
├── backend/           # Core backend server
├── frontend/          # Core frontend app
├── backend-api/       # Backend plugin API
├── frontend-api/      # Frontend plugin API
├── common/            # Shared types/utilities
│
├── auth-backend/      # Core auth service
├── auth-common/       # Auth contracts
├── auth-frontend/     # Auth UI
│
├── catalog-*/         # Entity management
├── notification-*/    # Notifications
├── queue-*/           # Queue abstraction
├── healthcheck-*/     # Health monitoring
├── theme-*/           # UI theming
└── ...

plugins/
├── auth-github-backend/     # GitHub OAuth provider
├── auth-credential-backend/ # Username/password auth
├── auth-ldap-backend/       # LDAP auth provider
│
├── queue-bullmq-backend/    # BullMQ implementation
├── queue-bullmq-common/
├── queue-memory-backend/    # In-memory implementation
├── queue-memory-common/
│
└── healthcheck-http-backend/ # HTTP health strategy
```

## Plugin Interface Pattern

Plugins implement interfaces defined in packages:

```typescript
// core/queue-api/src/types.ts
export interface QueuePlugin {
  type: "queue";
  createQueue(name: string, options: QueueOptions): Queue;
}

// plugins/queue-bullmq-backend/src/index.ts
export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerService(queuePluginRef, {
      type: "queue",
      createQueue: (name, options) => new BullMQQueue(name, options),
    });
  },
});
```

## Package layout of one plugin

Inside `core/` or `plugins/`, one plugin can take two shapes:

| Shape | Packages | `checkstack.type` | Used by |
|-------|----------|-------------------|---------|
| Three packages | `{name}-common`, `{name}-backend`, `{name}-frontend` | `common`, `backend`, `frontend` | Every plugin in this repository |
| Single package | `{name}` with `src/common`, `src/backend`, `src/frontend` | `plugin` | Standalone plugins from `create-checkstack-plugin` |

Both load the same way at runtime and are installed through the Plugin Manager.
The single package exposes `./common`, `./backend` and `./frontend` entry points
and one built frontend remote. See
[Plugin distribution](/checkstack/developer-guide/architecture/plugin-distribution/#single-package-plugins).
Do not migrate a core plugin to the single form; its parts are published and
versioned separately.

## CLI Scaffolding

`bun run create` scaffolds a full plugin (common + backend + frontend) by default, or a single package with `--kind`. Pass flags to skip the prompts:

```bash
# A core package set
bun run create auth-oauth --kind full --location core --yes

# A replaceable plugin
bun run create auth-okta --kind full --location plugins --yes

# The same plugin as ONE package (checkstack.type "plugin")
bun run create auth-okta --single --location plugins --yes
```

It writes one root changeset for the packages it created and refreshes the TypeScript references.
