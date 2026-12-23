# Manual end-to-end checks

Specs in this directory are **not** part of the CI suite. The default Playwright
run uses `testDir: "./tests"` (see `../playwright.config.ts`), so nothing here is
picked up by `bun run test:e2e` or a shard. They are kept in the repo because
they exercise a flow that needs a service CI does not have.

## Sign in with Backstage (`backstage-sign-in.spec.ts`)

A real browser click-through of the personal **Sign in with Backstage** flow
against a live Backstage 1.57 app with the New Frontend System:

```
Settings > Personal > Notification settings > Your channels > Backstage
  > Sign in with Backstage
  > Backstage sign-in (guest)
  > Backstage OAuth consent page
  > Authorize
  > back in Checkstack showing Connected
```

It also runs the admin **Test sign-in** button first (a passing test is what
makes the sign-in button available to people).

### What you need

1. A running Backstage smoke app that is reachable from Checkstack over the
   network (a `10.x` / `192.168.x` address; **loopback is refused by
   Checkstack's SSRF guard**, so `http://localhost:17117` does not work). The
   app used for this check lives outside this repo; its `app-config.smoke.yaml`
   moves the backend to port `17117` and registers Checkstack as a static OAuth
   client.
2. A static token for Checkstack (`backend.auth.externalAccess`) and the static
   OAuth client's secret, exported in the environment as `CHECKSTACK_TOKEN` and
   `CHECKSTACK_CLIENT_SECRET` (the same values the smoke app was started with).
3. A built Checkstack frontend (`bun run --filter @checkstack/frontend build`)
   and a reachable Postgres (the harness resets its own database).

### Run it

```sh
cd core/e2e
CHECKSTACK_E2E_PORT=3128 \
CHECKSTACK_E2E_DB_NAME=checkstack_e2e_bsconsent \
CHECKSTACK_INSTANCE_NAMESPACE=checkstack-e2e-bsconsent \
CHECKSTACK_TOKEN="$CHECKSTACK_TOKEN" \
CHECKSTACK_CLIENT_SECRET="$CHECKSTACK_CLIENT_SECRET" \
SHOTS_DIR=/tmp/bs-shots \
bunx playwright test --config manual/playwright.config.ts --reporter=line
```

Environment overrides:

| Variable | Default | Meaning |
| --- | --- | --- |
| `CHECKSTACK_E2E_PORT` | `3128` | Checkstack port (the harness boots its own backend). |
| `CHECKSTACK_E2E_DB_NAME` | `checkstack_e2e_bsconsent` | Isolated Postgres database, reset on every run. |
| `CHECKSTACK_INSTANCE_NAMESPACE` | `checkstack-e2e-bsconsent` | Namespace for shared infrastructure. |
| `CHECKSTACK_BACKSTAGE_BASE_URL` | `http://10.10.0.168:17117` | Backstage backend URL Checkstack calls (its frontend consent page is derived from the app; the smoke config serves it on `:17118`). |
| `CHECKSTACK_BACKSTAGE_CLIENT_ID` | `checkstack` | Static OAuth client id. |
| `CHECKSTACK_TOKEN` | (required) | Backstage static token for Checkstack. |
| `CHECKSTACK_CLIENT_SECRET` | (required) | Static OAuth client secret. |
| `SHOTS_DIR` | unset | Where the screenshots are written (unset = none). |

The spec boots Checkstack through the shared harness
(`../scripts/start-e2e-server.ts`, the same one the CI suite uses) on the port
above and stops it when Playwright exits. Stop the Backstage app yourself when
you are done; this spec does not manage it.

## Checkstack embed in Backstage (`backstage-embed.spec.ts`)

A real browser click-through of the **Backstage -> Checkstack embed** integration
against a live, seeded Checkstack and a running Backstage smoke app with the four
Checkstack plugins installed. Nothing is mocked:

```
Catalog entity (checkstack.dev/system-id annotation)
  > Checkstack entity tab
  > "Connect Checkstack"
  > Checkstack OAuth consent pop-up ("Authorize access" > Allow)
  > the tab renders the linked system's live widgets AS the viewer
```

The second test drives the home widgets, the setup checker, the personal
connection page and the link review. The connection the plugin requests is
read-only (`checkstack:write:none`), so the link review's manage actions are
HIDDEN (denied -> hidden); the spec asserts they are absent.

Both themes are captured: the spec follows the Backstage theme, so run it once
per `CHECKSTACK_EMBED_THEME` and the screenshots land as `<name>-light.png` /
`<name>-dark.png` in `SHOTS_DIR`.

### What you need

1. A running Backstage smoke app reachable from the browser, with the four
   Checkstack plugins installed (`@checkstack/backstage-plugin`,
   `-common`, `-backend`, `-catalog-backend-module`). Its `app-config.smoke.yaml`
   points `checkstack.baseUrl` at Checkstack and sets
   `checkstack.tokenEncryptionSecret`; its backend `baseUrl` must be a LOOPBACK
   host (`http://localhost:17117`) because Checkstack's DCR accepts an `http`
   redirect URI only on loopback.
2. Checkstack running and SEEDED, with MCP OAuth and dynamic client registration
   enabled (`auth.setMcpOAuthSettings`), a catalog system for the entity under
   test, and a `backstage` GitOps provider pointing at the smoke app's catalog.
   The annotation-link reporter reads that catalog (as the provider's service
   account) and stores the link for the entity under test; NO
   `plugin_backstage.backstage_entity_links` row is seeded by hand. Checkstack
   needs a BUILT frontend (`bun run --filter @checkstack/frontend build`): the
   consent page is served from it.
   The home widgets resolve the viewer's "my systems" from their Checkstack
   identity (the systems their teams own or edit, plus the systems they follow),
   so the signed-in admin must OWN the system through a team or FOLLOW it; a
   viewer who manages nothing and follows nothing sees no home widget, which is
   the intended "my systems" answer. Follow it with `notification.setFollow`
   (`targetTypeId: "catalog.system"`, `resourceKey: <systemId>`).
   Enable DCR BEFORE the smoke backend starts: the plugin registers its client at
   startup and does not retry, so a backend started before DCR is on answers
   `POST /connect/start` with 409 until it is restarted.
3. Checkstack's DCR rate limit is per IP; the smoke backend re-registers a client
   on every boot when its database is not persisted. Raise
   `dcrRateLimitMax` (or give the smoke backend a file-backed database) if you
   restart it often.

### Run it

```sh
cd core/e2e
CHECKSTACK_EMBED_BASE_URL=http://localhost:3131 \
CHECKSTACK_BACKSTAGE_FRONTEND_URL=http://10.10.0.168:17118 \
CHECKSTACK_EMBED_THEME=light \
SHOTS_DIR=/tmp/bs-embed-shots \
bunx playwright test --config manual/backstage-embed.playwright.config.ts --reporter=line
```

Environment overrides:

| Variable | Default | Meaning |
| --- | --- | --- |
| `CHECKSTACK_EMBED_BASE_URL` | `http://localhost:3131` | Checkstack base URL. |
| `CHECKSTACK_BACKSTAGE_FRONTEND_URL` | `http://10.10.0.168:17118` | Backstage app URL the browser drives. |
| `CHECKSTACK_EMBED_THEME` | `light` | `light` or `dark`; drives Playwright's `colorScheme`. |
| `CHECKSTACK_EMBED_ADMIN_EMAIL` | `alex@acme.dev` | Checkstack admin signed in over the API for the one-click consent. |
| `CHECKSTACK_EMBED_ADMIN_PASSWORD` | `Checkstack-Demo-2026` | Its password (never logged). |
| `CHECKSTACK_EMBED_COMPONENT` | `checkout-api` | The annotated component under test. |
| `CHECKSTACK_EMBED_LINK_MANAGEMENT` | unset | `1` when the smoke app sets `checkstack.allowLinkManagement: true`: the link review is then expected to OFFER Link / Reject / Restore, and a third test drives all three. |
| `CHECKSTACK_EMBED_SUGGESTED_SYSTEM` | `Checkout API` | A Checkstack system named like the component, so Checkstack suggests linking it (needed by the link management test). |
| `SHOTS_DIR` | unset | Where the screenshots are written (unset = none). |

Unlike the sign-in spec, this one does **not** boot Checkstack: it expects a
running instance, so it can be driven against a seeded instance you started by
hand. Stop both services yourself when you are done.
