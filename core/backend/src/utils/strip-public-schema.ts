export {
  prepareRuntimeMigrationsFolder,
  stripPublicSchemaFromSql,
} from "@checkstack/backend-api/host";
/**
 * Plugin migration folders are prepared by the shared helper in
 * `@checkstack/backend-api`, so the runtime and the integration-test database
 * (`withTestDb`) run exactly the same SQL.
 */
