/**
 * `@checkstack/ui/host`: what only the platform's own packages use.
 * It can change in any release, so a plugin must not import from it.
 */
export { hasBreadcrumbTrail } from "./components/Breadcrumb";
export { useShowErrorDetails } from "./components/errorDetails";
export { SHELL_MAIN_ID } from "./shell-scroll/shell-scroll";
export { porcelainTokens } from "./tokens/porcelain";
