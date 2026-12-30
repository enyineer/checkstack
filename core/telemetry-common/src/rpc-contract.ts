import {
  createClientDefinition,
  proc,
  ResourceIdSchema,
} from "@checkstack/common";
import { z } from "zod";
import { projectCreatedSourceForModel } from "./ai-projections";
import { telemetryAccess, telemetryResourceTypes } from "./access";
import { pluginMetadata } from "./plugin-metadata";
import {
  TelemetrySourceSchema,
  CreateTelemetrySourceSchema,
  UpdateTelemetrySourceSchema,
  SourceTypeDescriptorSchema,
  WebhookInfoSchema,
  PushInfoSchema,
  TestSourceConfigInlineSchema,
  TestExistingSourceSchema,
  TestSourceConfigResultSchema,
  BindableStreamSchema,
  OwningTeamIdSchema,  SourceIdSchema,
  SourceTypeIdSchema,
} from "./schemas";
import { TelemetrySignalSchema } from "./signal-model";

/**
 * Telemetry platform RPC contract (oRPC contract-first). Source INSTANCES are
 * the only team-scopable resource; the source-type catalog is a no-instance
 * editor helper. Every write proc declares exactly one `instanceAccess` mode
 * (see `.claude/rules/rlac.md`); the mode choices mirror the reviewed
 * logstream/metricstream contracts.
 *
 * Stream-binding authorization is NOT expressed here: it is enforced in the
 * handlers through the owning sink's `assertBindable`, because the platform
 * cannot depend on any stream plugin's access rules.
 */
export const telemetryContract = {
  // ==========================================================================
  // SOURCE TYPE CATALOG
  // ==========================================================================

  /**
   * List the contributed source types (the "New source" catalog), optionally
   * filtered to types that can emit a signal. `type-scoped` so a team-scoped
   * source manager (a grant on ANY source, or create-capability) can open the
   * catalog without the global rule - the rlac.md fix over `global: true` for
   * an editor helper reached by team-scoped managers.
   */
  listSourceTypes: proc({
    ai: {
      label: "List source types",
      effect: "read",
      description:
        "List the available telemetry source types (pull, webhook, push, derive and listener types) with the config fields each needs, optionally filtered by signal (logs, metrics, traces). Use this to choose a sourceTypeId and learn its config before {{tool:telemetry.createSource}}.",
    },
    userType: "authenticated",
    access: [telemetryAccess.read],
    instanceAccess: { by: "type" },
  })
    .input(z.object({ signal: TelemetrySignalSchema.optional() }).optional())
    .output(z.object({ sourceTypes: z.array(SourceTypeDescriptorSchema) })),

  // ==========================================================================
  // SOURCE INSTANCE CRUD
  // ==========================================================================

  /**
   * Create a source instance. A team member with a create-capability grant may
   * pass a requested owning `teamId`; the middleware writes the owning-team
   * grant for the created `id`. The handler ADDITIONALLY authorizes every
   * binding via the owning sink's `assertBindable`. For webhook-mode types the
   * result carries the endpoint info with the secret shown ONCE.
   */
  createSource: proc({
    ai: {
      label: "Create source",
      effect: "mutate",
      names: {
        "bindings.streamId": { noun: "stream", read: { procedure: "listBindableStreams", items: "streams" } },
        satelliteId: { noun: "satellite", read: { procedure: "getSatellite", plugin: "satellite", args: { id: "$id" } } },
      },
      description:
        "Create a telemetry source that ingests data into one or more streams. Give a sourceTypeId from {{tool:telemetry.listSourceTypes}}, its config and bindings to stream ids from {{tool:telemetry.listBindableStreams}}. Any webhook secret or push token generated is redacted from the result; the operator can replace it in the UI to see a new one.",
      projectResult: projectCreatedSourceForModel,
    },
    userType: "authenticated",
    access: [telemetryAccess.manage],
    instanceAccess: { by: "create", teamIdParam: "teamId", idField: "id" },
    accessNote: {
      summary: 
        "a newly added ${{ secrets.NAME }} reference requires the global telemetry source manage rule or secrets.secret-reference.operate. " +
        "Every bound stream, and the input stream of a derive source, requires manage on that stream.",
    },
  })
    .input(CreateTelemetrySourceSchema.extend({ teamId: OwningTeamIdSchema }))
    .output(
      TelemetrySourceSchema.extend({
        webhook: WebhookInfoSchema.optional(),
        /** For push-mode types: the minted bearer token, shown ONCE. */
        push: PushInfoSchema.optional(),
      }),
    ),

  updateSource: proc({
    ai: {
      label: "Update source",
      effect: "mutate",
      names: {
        "body.bindings.streamId": { noun: "stream", read: { procedure: "listBindableStreams", items: "streams" } },
        "body.satelliteId": { noun: "satellite", read: { procedure: "getSatellite", plugin: "satellite", args: { id: "$id" } } },
      },
      description:
        "Update a telemetry source's name, config, bindings, interval or enabled flag by id. Omitted secret config keys keep their stored value. Find source ids with {{tool:telemetry.listSources}}.",
    },
    userType: "authenticated",
    access: [telemetryAccess.manage],
    instanceAccess: { by: "id", idParam: "id" },
    accessNote: {
      summary: 
        "a newly added ${{ secrets.NAME }} reference requires the global telemetry source manage rule or secrets.secret-reference.operate, " +
        "and so does keeping a stored secret while its address changes (re-enter the secret instead). " +
        "Every bound stream, and a changed input stream of a derive source, requires manage on that stream.",
    },
  })
    .route({ method: "PATCH" })
    .input(z.object({ id: SourceIdSchema, body: UpdateTelemetrySourceSchema }))
    .output(TelemetrySourceSchema),

  deleteSource: proc({
    ai: {
      label: "Delete source",
      effect: "destructive",
      description:
        "Delete a telemetry source by id and stop its ingestion. Already ingested data stays in its streams. Find source ids with {{tool:telemetry.listSources}}.",
    },
    userType: "authenticated",
    access: [telemetryAccess.manage],
    instanceAccess: { by: "id", idParam: "id" },
    deletes: { resourceType: telemetryResourceTypes.source, idParam: "id" },
  })
    .route({ method: "DELETE" })
    .input(z.object({ id: SourceIdSchema }))
    .output(z.void()),

  /** Read a single source, authorized against the caller's grant on its id. */
  getSource: proc({
    ai: {
      label: "Get source",
      effect: "read",
      description:
        "Get one telemetry source by id with its config (secret values are never returned, only which secret fields are stored), bindings and status. Find source ids with {{tool:telemetry.listSources}}.",
    },
    userType: "authenticated",
    access: [telemetryAccess.read],
    instanceAccess: { by: "id", idParam: "id" },
  })
    .input(z.object({ id: SourceIdSchema }))
    .output(TelemetrySourceSchema),

  /**
   * List sources the caller may read (post-filtered by grant), optionally
   * narrowed to instances bound to a stream / emitting a signal - the query
   * behind a stream detail page's "Sources" tab.
   */
  listSources: proc({
    ai: {
      label: "List sources",
      effect: "read",
      description:
        "List the telemetry sources you can read, optionally filtered by streamId, signal or sourceTypeId. Use this to see what feeds a stream or to find a source id.",
    },
    userType: "authenticated",
    access: [telemetryAccess.read],
    instanceAccess: { by: "listFilter" },
  })
    .input(
      z
        .object({
          streamId: ResourceIdSchema.optional().describe(
            "Only sources bound to this stream id.",
          ),
          signal: TelemetrySignalSchema.optional().describe(
            "Only sources that emit this signal.",
          ),
          sourceTypeId: SourceTypeIdSchema.optional(),
        })
        .optional(),
    )
    .output(z.object({ sources: z.array(TelemetrySourceSchema) })),

  /**
   * List the streams the caller may BIND for a signal (the binding editor's
   * per-signal picker). The owning sink resolves and FILTERS the list to
   * streams the caller may manage - the platform never learns what a stream
   * is. `type-scoped` at manage level: an editor helper reached by team-scoped
   * source managers before an instance exists.
   */
  listBindableStreams: proc({
    ai: {
      label: "List bindable streams",
      effect: "read",
      description:
        "List the streams a source can be bound to for one signal (logs, metrics or traces), or for all of them without a signal, as id and name. Use the ids as bindings in {{tool:telemetry.createSource}}.",
    },
    userType: "authenticated",
    access: [telemetryAccess.manage],
    instanceAccess: { by: "type" },
  })
    .input(z.object({ signal: TelemetrySignalSchema.optional().describe("Leave out for the streams of every signal.") }).optional())
    .output(z.object({ streams: z.array(BindableStreamSchema) })),

  // ==========================================================================
  // WEBHOOK SECRET
  // ==========================================================================

  /**
   * Rotate a webhook-mode instance's endpoint secret. The previous secret
   * stops verifying immediately; the new one is shown ONCE.
   */
  rotateWebhookSecret: proc({
    docs: {
      summary: "Mint a new webhook signing secret for a telemetry source",
      sideEffects: [
        "Replaces the source's signing secret; senders using the old secret are rejected.",
      ],
      notes: [
        "The new secret is returned once in plaintext and cannot be read again.",
        "Needs the global credential manage rule; team grants do not apply.",
      ],
      idempotent: false,
    },
    ai: {
      exclude:
        "Returns a newly minted webhook signing secret in plaintext. Credential material must not enter a model context or transcript; replace it in the UI.",
    },
    operationType: "mutation",
    userType: "authenticated",
    // Admin: the new credential grants ingest access. Global on purpose (the
    // rule's own `source-credential` type has no team grants), so a team that
    // owns a source cannot mint a token for it.
    access: [telemetryAccess.credential.manage],
    instanceAccess: { by: "global" },
  })
    .input(z.object({ id: SourceIdSchema }))
    .output(WebhookInfoSchema),

  /**
   * Rotate a push-mode instance's bearer token. The previous token stops
   * verifying immediately (cross-pod caches are invalidated); the new one is
   * shown ONCE.
   */
  rotatePushToken: proc({
    docs: {
      summary: "Mint a new bearer push token for a telemetry source",
      sideEffects: [
        "Replaces the source's push token; senders using the old token are rejected.",
      ],
      notes: [
        "The new token is returned once in plaintext and cannot be read again.",
        "Needs the global credential manage rule; team grants do not apply.",
      ],
      idempotent: false,
    },
    ai: {
      exclude:
        "Returns a newly minted bearer push token in plaintext. Credential material must not enter a model context or transcript; replace it in the UI.",
    },
    operationType: "mutation",
    userType: "authenticated",
    // Admin: the new credential grants ingest access. Global on purpose (the
    // rule's own `source-credential` type has no team grants), so a team that
    // owns a source cannot mint a token for it.
    access: [telemetryAccess.credential.manage],
    instanceAccess: { by: "global" },
  })
    .input(z.object({ id: SourceIdSchema }))
    .output(PushInfoSchema),

  // ==========================================================================
  // CONFIG TEST
  // ==========================================================================

  /**
   * Dry-run a fresh (inline) config without persisting anything (the editor's
   * "Test connection", no stored secrets to reuse). `type-scoped` at operate
   * level: reached from the editor BEFORE an instance exists, so there is no id
   * to scope on; the caller needs the global operate rule or a manage-level or
   * create-capability team grant on sources. Reusing an existing source's
   * stored secrets is the separate `testExistingSource` (a real id → `idParam` mode).
   */
  testSourceConfig: proc({
    docs: {
      summary: "Test the settings of a new telemetry source without saving them",
      sideEffects: ["Contacts the configured or given address; nothing is stored."],
    },
    ai: {
      label: "Test source config",
      effect: "mutate",
      description:
        "Test a candidate source type and config by trying to reach the source, without saving anything. Use it before {{tool:telemetry.createSource}} to validate credentials and endpoints.",
    },
    userType: "authenticated",
    access: [telemetryAccess.operate],
    // An `operate` rule is satisfied by a team Responder-or-higher role, so this
    // stays open to global operators and to teams that can operate, manage or
    // create sources.
    instanceAccess: { by: "type" },
    accessNote: {
      summary: 
        "a newly added ${{ secrets.NAME }} reference requires the global telemetry source manage rule or secrets.secret-reference.operate.",
    },
  })
    .input(TestSourceConfigInlineSchema)
    .output(TestSourceConfigResultSchema),

  /**
   * Dry-run an EXISTING source's config, filling omitted secret keys from its
   * stored values. `sourceId` is required and authorized by the `idParam`
   * instanceAccess mode (operate on that source) - the middleware enforces it, so
   * the handler has no per-source check of its own. A stored secret is only
   * sent to the address it was saved with (see `accessNote`). This
   * split replaced the old "type-scoped + in-handler manage on sourceId" shape so
   * the authorization is contract-declared and self-documenting.
   */
  testExistingSource: proc({
    docs: {
      summary: "Test a saved telemetry source with its stored settings",
      sideEffects: ["Contacts the configured or given address; nothing is stored."],
    },
    ai: {
      label: "Test existing source",
      effect: "mutate",
      description:
        "Test an existing telemetry source's config without changing it. Secrets you leave out are filled from the saved source, as long as the address stays the saved one. Find source ids with {{tool:telemetry.listSources}}.",
    },
    userType: "authenticated",
    access: [telemetryAccess.operate],
    instanceAccess: { by: "id", idParam: "sourceId" },
    accessNote: {
      summary: 
        "a newly added ${{ secrets.NAME }} reference requires the global telemetry source manage rule or secrets.secret-reference.operate, " +
        "and so does using a stored secret at another address than the saved one (enter the secret instead).",
    },
  })
    .input(TestExistingSourceSchema)
    .output(TestSourceConfigResultSchema),
};

// Client definition for type-safe usePluginClient / rpcClient.forPlugin usage.
export const TelemetryApi = createClientDefinition({ plugin: pluginMetadata, contract: telemetryContract });
