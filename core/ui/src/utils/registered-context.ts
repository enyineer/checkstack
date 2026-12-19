// The registered-context helper lives in @checkstack/frontend-api so the
// mutation-feedback context (read by the oRPC mutation wrapper) and the UI
// providers share one registry. Re-exported here for the UI's own contexts.
export { createRegisteredContext } from "@checkstack/frontend-api";
