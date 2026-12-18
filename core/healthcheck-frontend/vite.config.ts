import { defineFederationRemote } from "@checkstack/frontend-api/federation";

// Builds this CORE plugin as a Module Federation REMOTE so the lean public
// status-page bundle (which loads NO plugins) can `loadRemote` its
// status-widget renderers (banner, system health, group status, uptime) on
// demand. The admin app still bundles this plugin
// directly via `import.meta.glob` - this remote build is used ONLY by the
// public bundle. The host serves the built `dist/` under
// `/assets/plugins/<package>/` at runtime.
//
// We expose the LEAN public entry (only the status-widget renderers), NOT the
// full admin `index.tsx`, so the remote never pulls in the manage page's
// DataTable / react-virtual, and share only what that prop-only renderer needs.
export default defineFederationRemote({
  entry: "./src/public-plugin.tsx",
  sharedSet: "lean",
});
