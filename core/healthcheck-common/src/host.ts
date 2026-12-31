/**
 * `@checkstack/healthcheck-common/host`: what only the platform's own packages use.
 * It can change in any release, so a plugin must not import from it.
 */
export { isUnresolvedConfigSecret } from "./config-secret-markers";
export { strategyCategoryProblem } from "./strategy-category";
