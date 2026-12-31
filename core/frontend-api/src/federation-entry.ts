/**
 * `@checkstack/frontend-api/federation`: how a plugin builds its frontend. Import
 * it from a `vite.config.ts`, never from app code.
 *
 * @example
 * ```ts
 * import { defineFederationRemote } from "@checkstack/frontend-api/federation";
 *
 * export default defineFederationRemote();
 * ```
 */
export { defineFederationRemote, type FederationSharedSet } from "./federation";
