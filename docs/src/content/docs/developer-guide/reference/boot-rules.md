---
title: "Boot rules and errors"
description: "Every rule the host checks when a plugin is declared, loaded, installed or upgraded, with the code of its error and how to fix it."
sidebar:
  order: 3
---

Every error about a plugin carries a code such as `[CSP410]`. Find it below: each code has one section that says what the rule is and how to meet it. The codes never change, so you can search for them.

The same rules apply everywhere. The platform runs them when it starts, when a plugin is installed or upgraded while it runs, under `bun run dev` and in `createTestPlugin`. A plugin that passes its own tests and `bun run doctor` meets most of them before anybody installs it.

> [!NOTE]
> A broken plugin that was installed never stops the platform. It is left out together with the plugins that need it, the Plugins page shows the reason, and everything else runs. Only a plugin that ships with the platform stops the start.

You can read the code of a caught error with one call:

```ts
import { pluginErrorCodeOf } from "@checkstack/common";

try {
  await register();
} catch (error) {
  console.error(pluginErrorCodeOf(error)); // "CSP401"
}
```

## Loading a plugin

A plugin is imported, registered, migrated and initialized, in that order. Each step can refuse it.

### CSP101

**No plugin in the package.** The backend entry point has no default export with a `register` function, or the frontend entry point exports no plugin, or several without a default.

Fix: default-export `createBackendPlugin({ ... })` from the backend entry point and `createFrontendPlugin({ ... })` from the frontend one. If the package is a library, set `checkstack.type` in its `package.json` to `tooling`, or to `backend-api` for a plugin's contract package.

### CSP102

**The module could not be imported.** Importing the backend threw: a syntax error, a missing dependency, or an export that does not exist in the version of a `@checkstack/*` package this platform runs.

Fix: read the reason in the message. Run `bun run typecheck` and `bun run doctor` in the plugin, pack it again and install the new package.

### CSP103

**A copy of a platform package that does not match.** A plugin brought its own copy of a `@checkstack/*` package, and it keeps its shared state in another shape than the platform's.

Fix: do not bundle `@checkstack/*` packages. List them in `dependencies` and build the plugin against this release.

### CSP104

**The plugin would not share the platform's packages.** An installed plugin always runs on the platform's own copy of the `@checkstack/*` packages, `zod`, `drizzle-orm` and `@orpc/*`. This one would have used another copy, so the platform could not see what it registers, such as which settings are secret.

Fix: pack with `bun run pack` and never ship a `node_modules` folder in the package.

### CSP105

**Invalid plugin id.** A plugin id has up to 63 lowercase letters, digits and single dashes and starts with a letter. It names the API path and the database schema.

Fix: change `pluginId` in `definePluginMetadata`. Choose it well: changing it after the first release is a rename ([CSP107](#csp107)).

### CSP106

**The plugin id or package name is taken.** One id belongs to one package. The ids of the built-in plugins are reserved, and so are the names of the platform's packages.

Fix: choose another id or name. If your package replaces one that is installed, uninstall that one first without deleting its data; the new package then takes the data over.

A plugin that was installed before the platform checked ids, or whose id a new release needs for a built-in plugin, stops with this error after the upgrade. Nothing is deleted. Where its tables are depends on who used the schema `plugin_<id>` first:

| Situation | Where the tables are | What happens to them |
|---|---|---|
| Only your package used the id, and the platform now brings a built-in plugin with it | Moved to a schema of their own, named after both: `plugin_widgets__acme_widgets` for `@acme/widgets` | A version of the same package with a free id takes them back when it is installed. Deleting the data on uninstall removes that schema |
| Your package and the built-in plugin already shared the id | Still in `plugin_<id>`, next to the built-in plugin's tables | They stay there, also when you uninstall the package and delete its data. The platform cannot tell safely whose table is whose, so it never drops one |

To see which case applies, and to copy shared tables into the schema of the version with a new id:

```sql
SELECT name, metadata_plugin_id, data_schema FROM public.plugins WHERE is_uninstallable;
-- data_schema is empty: the tables are in plugin_<metadata_plugin_id>

CREATE TABLE "plugin_acme-widgets"."items" (LIKE "plugin_widgets"."items" INCLUDING ALL);
INSERT INTO "plugin_acme-widgets"."items" SELECT * FROM "plugin_widgets"."items";
```

As the author, ship that copy as a migration of the version with the new id, so the people who run your plugin do nothing. In both situations, settings the package saved through `ConfigService` stay with the old id, because they cannot be told apart either.

### CSP107

**An upgrade changes the plugin id.** The id names the plugin's settings and database schema, so the new version would start empty.

Fix: keep the id. To rename a released plugin on purpose, list the old id in `previousPluginIds`; the platform then moves the schema and the settings.

### CSP108

**The database migration failed.** A statement in the plugin's `drizzle/` folder failed. The migration ran in a transaction, so nothing of it was applied.

Fix: fix the migration in a new file. Test it against a database at the previous version, not only an empty one.

### CSP109

**`init` failed.** The plugin's `init` threw.

Fix: the message ends with what it threw. When that is another rule, its code is shown instead of this one.

### CSP110

**`afterPluginsReady` failed.** The plugin's `afterPluginsReady` threw.

Fix: as above. Calls to other plugins belong here, not in `init`; make sure an optional one is missing gracefully.

### CSP112

**Something the plugin needs is missing.** The plugin uses a service or a required client of a plugin that is not installed, or that was left out itself.

Fix: install or repair the plugin the message names. This one then starts by itself. Wrap a client in `optional(...)` when the plugin can work without it.

### CSP113

**Plugins depend on each other.** Two or more plugins need each other's services before either can start. The message shows the circle.

Fix: declare one of the calls under `registerInit({ clients })`, whose order is only a wish, or resolve the service later with `env.getService(ref)`.

### CSP114

**`registerInit` was called twice.** A plugin has one `init`.

Fix: call `registerInit` exactly once from `register()`.

### CSP115

**A migration was changed after it ran (warning).** This database ran an earlier version of the file, so the change was not applied. Queries may fail on columns that are missing.

Fix: restore the file as it was released and put the change into a new migration (`bun run generate`). Never edit, rename or reorder a migration that a database may have run.

## Services and extension points

`register()` declares what a plugin offers. `init` builds it and contributes to other plugins.

### CSP201

**Contributing from `register()`.** `env.getExtensionPoint(...)` was called before `register()` returned.

Fix: move the contribution into `registerInit({ init })`, where the services it needs exist.

### CSP202

**A contribution that needs an order was not declared.** Consumers of this point's service start after its contributors (the queue and cache backends), so the host must know the contributors before it orders the plugins.

Fix: add `contributes: [thePoint]` to `registerInit`.

### CSP203

**Only one plugin may contribute.** The point has a single slot, and another installed plugin fills it.

Fix: uninstall one of the two plugins.

### CSP204

**The extension point is already offered.** Two plugins offer the same point.

Fix: give yours an id under your own plugin id.

### CSP205

**Nobody offers the extension point (warning).** The contribution has no effect. The plugin that owns the point is not installed, or the id is misspelled.

Fix: install the plugin that owns the point. The contribution is delivered to it when it starts.

### CSP206

**The extension point has no such method.** A method name is misspelled, or the plugin was built for another version of the point.

Fix: use one of the methods the message lists.

### CSP207

**A contribution was refused.** The plugin that owns the point rejected the definition.

Fix: the reason follows in the message. When it is another rule, its code is shown instead.

### CSP208

**Declared too late.** What a plugin offers (its init, extension points, resources, capabilities) was declared after `register()` had returned.

Fix: move the call into `register()`.

### CSP209

**The result of a contribution was used, but nobody received it.** A method such as `defineProblemKind` returns a handle, and no installed plugin offers the point.

Fix: install the plugin that owns the point, or check that it is there before you use the handle.

### CSP210

**Service not found.** No loaded plugin provides the service.

Fix: install the plugin the id names and list the service in `registerInit({ deps })`, so its plugin starts first.

### CSP211

**The service is already provided.** A service has one provider. A plugin can never replace a service of the platform or of another plugin.

Fix: give yours an id under your own plugin id: `createServiceRef({ plugin: pluginMetadata, id: "<name>" })`.

### CSP212

**A service id outside the plugin's namespace.** The services of a plugin that does not ship with the platform start with its plugin id.

Fix: rename the ref to `<pluginId>.<name>`.

### CSP213

**A host service.** `hostServices` are for the plugins that ship with the platform.

Fix: use the services in `coreServices`, or an extension point.

### CSP214

**A required client is not installed.** `registerInit({ clients })` names a plugin that is not here.

Fix: install it, or wrap the entry in `optional(...)`.

## Ids and definitions

These are checked where you write them, so most appear in a unit test already.

### CSP301

**Not a valid id.** Ids of hooks, slots, services, extension points, apis, field kinds and settings follow one shape: `<pluginId>.<name>`, each part starting with a lowercase letter. A resource noun and a capability key have no dot, because the plugin id is added for you.

Fix: follow the example in the message.

### CSP302

**An id outside the plugin's namespace.** A plugin contributes only ids that start with its own plugin id.

Fix: write the local id only (`"nats"`), and the platform adds your plugin id.

### CSP303

**A duplicate id.** An id is unique per registry. The message names both plugins.

Fix: choose another local id. When one plugin registered it twice, remove one call.

### CSP304

**A definition without an id.** The definition has no `id`, or an empty one.

Fix: set it.

### CSP305

**A shared id with another meaning.** A field kind with this id exists with another value schema.

Fix: use your own `<pluginId>.<name>`, or import the existing kind.

### CSP306

**A broken migration chain.** A `Versioned` config needs one migration per version step, from the oldest stored version to `version`.

Fix: add the missing step. Each one raises the version by exactly one.

### CSP307

**A config schema without bounds.** Every config field has a description, every string and array a `.max()` and every number a `.min()` and `.max()`.

Fix: fix the fields the message lists. Checked in development and in tests.

### CSP308

**A secret field the platform cannot key.** A `secret()` inside an array, a record or an intersection has no fixed place, or two secrets share an id.

Fix: put the secret at a fixed field of an object and give it `secret({ id: "..." })`.

### CSP309

**Secret and templated at once.** A field is marked both as a secret and as `x-templatable`. The two are resolved in different steps.

Fix: keep one of them. A secret can hold a `${{ secrets.NAME }}` reference.

### CSP310

**A message key with a dot.** Keys of `defineMessages` are flat.

Fix: use another separator.

### CSP311

**An invalid form, gate or duration.** A helper such as `defineForm`, `registryConfig` or a gate was given something it cannot use.

Fix: the message says what.

### CSP312

**Invalid routes.** `createRoutes` or `mergeRoutes` was given a parent, a path or a legacy path that does not work.

Fix: pass the route object itself to point at a route of another call.

### CSP313

**Invalid settings page.** A settings page, section or `defineSettings` definition names something twice, or misses a part.

Fix: the message names the page and the section.

### CSP314

**An invalid default backend.** A queue or cache backend declares `isDefault` although another one does, or needs settings to start.

Fix: only one backend is the default, and every field of its config needs a default.

### CSP315

**A procedure without `operationType`.** The platform cannot tell a query from a mutation.

Fix: add `operationType` to `proc({ ... })`.

### CSP316

**A hook payload its own schema rejects.** The event was emitted with a payload that does not match, so every listener would drop it.

Fix: emit what the schema accepts. A schema with a `.transform()` to another type cannot be used for a hook, because the payload is parsed again on delivery.

### CSP317

**A helper called without an argument it needs.** Most often `plugin`: every `define*` and `create*` helper takes one object with named arguments, and `plugin` is your plugin's metadata. A plugin in plain JavaScript, or one built against an older version, gets here because no type check caught the call.

Fix: pass the argument the message names.

```ts
export const readItems = defineAccessRule({
  plugin: pluginMetadata,
  resource: "item",
  level: "read",
  label: "Item",
  labelPlural: "Items",
  description: "Read items",
});
```

## Resources and contracts

The host checks every contract after `init`, before it serves the plugin.

### CSP401

**An unregistered access rule.** A procedure uses a rule nobody registered, so nobody could ever hold it.

Fix: register its resource with `env.registerResource`, or the rule with `env.registerAccessRules`, in the plugin that owns it.

### CSP402

**`instanceAccess` reads a field that does not exist.** The path is not in the procedure's input, so every team-scoped call would be denied.

Fix: fix the option the message names, or add the field to `.input(...)`.

### CSP403

**`listFilter` with the wrong number of rules.** The handler receives one read scope.

Fix: name exactly one rule in `access`.

### CSP404

**Unbounded input.** A string or array in the input has no `.max()`.

Fix: add one. `ResourceIdSchema` is bounded already.

### CSP405

**The resource is registered twice.**

Fix: call `env.registerResource` once per resource.

### CSP406

**Owned by another plugin.** A resource or a capability was built with another plugin's metadata.

Fix: build it with your own `pluginMetadata`.

### CSP407

**Too early.** `provide()` or `linksChanged()` of a resource was called before `init`.

Fix: call it from `init`.

### CSP408

**An inheriting resource without links.** A resource registered with `inherits` never supplied its links, so team access could not follow them.

Fix: call `registration.provide({ links: { parentsOf, childrenOf } })` in `init`.

### CSP409

**Capabilities for only some rules.** A resource's rules are either all claimed by your capabilities, or none of them is.

Fix: claim every level, or none to get the default capabilities.

### CSP410

**A team-scoped resource that is not registered.** The contract lets teams be granted access to a type, but `env.registerResource` was never called for it. Nobody could find it by name when sharing it.

Fix: call `env.registerResource({ resource })` in `register()` and `provide({ resolver })` in `init`.

### CSP411

**A router the host cannot serve.** Two routers were registered for one API version, or a router was not built with `implementContract`, so its procedures would skip authorization.

Fix: register one router per version, and build it with `implementContract(contract)`.

### CSP412

**An invalid API version.** Versions are positive integers.

Fix: fix `apiVersion` in the plugin's metadata, or the `version` passed to `registerRouter`.

### CSP413

**A resource that is its own parent.**

Fix: point `inherits.parent` at another resource.

## Settings, jobs and handlers

### CSP501

**Settings registered after the router.** The host serves the settings procedures as part of the plugin's router.

Fix: call `env.registerSettings` before `rpc.registerRouter`.

### CSP502

**The settings are registered twice.**

Fix: call `env.registerSettings` once per definition.

### CSP503

**A job or worker that cannot be registered.** Its id is empty or used twice (jobs and workers of a plugin share one set of ids), or its `cron` pattern does not parse.

Fix: give each its own id, and correct the pattern.

### CSP504

**Jobs that cannot share a queue.** Jobs that pin the same queue and group need the same `retries`, and a worker needs a queue of its own.

Fix: remove `names` so each gets its own queue, or align `retries`.

### CSP505

**No queue.** A job or worker was used in a process without a queue manager.

Fix: in a test, use `createTestPlugin`.

### CSP506

**An HTTP handler that cannot be mounted.** A path or segment is invalid or taken, or `maxBodyBytes` is not a positive whole number.

Fix: choose another path. The message names the plugin that has it.

### CSP507

**A hook subscription without its own worker group.** A `work-queue` subscription needs a `workerGroup`, unique within the plugin.

Fix: set one per subscription. It is stored, so do not rename it later.

### CSP508

**A hook of another plugin.** A hook is emitted by the plugin its id starts with.

Fix: define your own hook. To announce that one of your objects changed, use `emitResourceLifecycle`.

## Frontend

These appear in the browser console, naming the plugin. The other plugins keep working.

### CSP601

**An extension id outside the plugin's namespace.**

Fix: build extensions with `extensionScope({ plugin: pluginMetadata })` and pass the local id only.

### CSP602

**An extension id is used twice in a slot.**

Fix: choose another id.

### CSP603

**A settings page the plugin may not register.** A page id is a shared part of the URL, so it is the plugin id or starts with `<pluginId>-`.

Fix: rename the page, or register the page in the plugin that owns it.

### CSP604

**An api the plugin may not provide.** The api belongs to the platform or another plugin, or its id is outside the plugin's namespace.

Fix: name the ref `<pluginId>.<name>`.

### CSP605

**Conflicting routes.** A URL is used twice, or belongs to the platform.

Fix: routes of an installed plugin live under `/<pluginId>`. Remove `mount`.

### CSP606

**The plugin id is already registered.** Two frontends share a plugin id.

Fix: See [CSP106](#csp106).

### CSP607

**A mention type that is taken or outside the namespace.**

Fix: name it `<pluginId>.<name>`.

### CSP608

**A display-name namespace that is taken or outside the namespace.**

Fix: name it `<pluginId>.<name>`, once.

### CSP609

**A route of another plugin.** The route was created with another plugin's id.

Fix: create routes with your own `pluginMetadata`.

### CSP610

**Apis that need each other.** The factories form a circle. The message shows it.

Fix: resolve one of them when it is used, not when it is created.

### CSP611

**A page without a loader.**

Fix: add `load` to the page registration.

## Installing, upgrading and removing

Shown on the Plugins page and in the plugin events.

### CSP701

**The source was not found.** The package, release or uploaded file does not exist, or the request was incomplete.

Fix: check the name, the version and the tag.

### CSP702

**The source could not be reached.** The registry or GitHub did not answer, or answered with an error.

Fix: try again. Behind a proxy, check Settings > Outbound proxy.

### CSP703

**The source refused access.**

Fix: set the token the message names, with read access to the package.

### CSP704

**The package is too large.**

Fix: pack without build caches and assets the plugin does not need.

### CSP705

**Not a plugin package.** The file has no valid `package.json`, or was not packed as a plugin.

Fix: pack it with `bun run pack`.

### CSP706

**The package is not the one that was published.** A checksum does not match. The bytes were changed on the way, or in the store.

Fix: install it again from its original source. If it happens again, do not trust that source.

### CSP707

**The plugin does not support this platform.** `checkstack.engines` is missing, is not a version range, or excludes this version.

Fix: install a version of the plugin built for this platform. As the author, test the plugin and widen the range.

### CSP708

**Built for a newer plugin API.**

Fix: update the platform, or install an older version of the plugin.

### CSP709

**A dependency range excludes the platform's version.** An installed plugin runs on the platform's packages, whatever version it asks for.

Fix: widen the range in the plugin's `dependencies` and test it, or update the platform.

### CSP710

**A dependency the platform does not have.**

Fix: remove it, or pack your own packages together with `bun run pack -- --bundle`.

### CSP711

**An unresolved `workspace:` range.** The package was packed with `bun pm pack`.

Fix: pack it with `bun run pack`, which writes the real versions.

### CSP712

**Two frontends with the same remote name.** The name is derived from the package name, and one would replace the other.

Fix: rename one of the packages.

### CSP713

**The stored package is missing.** The platform restores plugins from its own store, and this one is not in it.

Fix: install the plugin again from its source. Its data is still there.

### CSP714

**An upgrade did not start.** The new version failed, and the version before it is running again. The code of the reason is part of the message. A migration the new version already ran stays: released versions must work with the next version's schema.

Fix: fix the reason, or stay on the old version.

### CSP715

**A built-in plugin cannot be uninstalled.**

### CSP716

**The plugin is not installed.** The request names a plugin that is not here. Somebody may have removed it in the meantime.

Fix: reload the page, or install the plugin.

### CSP717

**Another change is running.** One plugin is installed or removed at a time, across all instances.

Fix: wait until it is done.

### CSP718

**The plugin id was given to a built-in plugin.** A platform update brought a built-in plugin with the id of an installed one. The built-in plugin runs. The installed one does not, and its data was moved to the schema the message names. Nothing was deleted.

Fix: upgrade to a version of the plugin with an id of its own. It takes the data back when it lists the old id in `previousPluginIds`. Or uninstall the plugin.

### CSP719

**The plugin's dependencies could not be installed.**

Fix: check that this instance can reach the npm registry it is configured with.

### CSP720

**A server did not unload the plugin in time.** An uninstall deletes data only after every running server stopped using the plugin. The plugin is switched off, and its tables, settings and stored package are kept. The message names the servers.

Fix: wait until the named servers are done with the plugin's jobs, or restart them, and uninstall the plugin again.
