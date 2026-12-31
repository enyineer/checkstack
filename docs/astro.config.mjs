// @ts-check
import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";
import mermaid from "astro-mermaid";
import remarkGithubAdmonitions from "remark-github-admonitions-to-directives";
import starlightLlmsTxt from "starlight-llms-txt";
import { movedPages } from "./redirects.mjs";

// Guidance an AI agent reads at the top of /llms.txt before it installs or
// operates Checkstack for someone. Keep it short and factual; the linked doc
// sets carry the detail.
const llmsTxtDetails = `Checkstack is self-hosted. It ships as the container image \`ghcr.io/enyineer/checkstack\` and needs PostgreSQL. Redis is optional (BullMQ queue and distributed cache for multi-pod setups).

Notes for AI agents installing Checkstack for a user:

- Start with the "Installation and operations" set below. Docker Compose is the recommended single-host install; Kubernetes is covered there too.
- The reference compose file is https://raw.githubusercontent.com/enyineer/checkstack/main/docker-compose.yml. It mounts the seccomp profile \`deploy/seccomp/checkstack-userns.json\` (same repo path) for the script sandbox, so download that file to the same relative path, or keep the compose file's \`security_opt\` settings when writing your own.
- Pin the image to a released version from https://github.com/enyineer/checkstack/releases. Do not leave \`<version>\` placeholders in files.
- Generate every secret with a CSPRNG (\`openssl rand -hex 32\` for \`ENCRYPTION_MASTER_KEY\`, \`openssl rand -base64 32\` for \`BETTER_AUTH_SECRET\`, \`openssl rand -hex 24\` for \`POSTGRES_PASSWORD\`). Never invent or reuse example values. Losing \`ENCRYPTION_MASTER_KEY\` makes stored secrets unrecoverable, so tell the user to back it up.
- \`BASE_URL\` must exactly match the URL the user types in the browser (protocol, host and port). A mismatch is the most common first-run failure.
- Readiness: \`GET /.checkstack/ready\` returns 200 once all plugins have loaded.
- The first admin is created by the person who fills in the onboarding form at \`/auth/onboarding\`. Do not fill it in for the user; hand them the URL.
- After install, an admin can enable the built-in MCP server (Settings -> Authentication -> MCP Server) so an agent can read incidents, health checks and SLOs over OAuth. The MCP surface is read-only; to manage configuration as code, use GitOps (see the "GitOps quickstart" guide).`;

export default defineConfig({
  site: "https://enyineer.github.io",
  base: "/checkstack",
  // Astro adds the base to the old address, not to the new one.
  redirects: Object.fromEntries(
    Object.entries(movedPages).map(([from, to]) => [`/${from}`, `/checkstack/${to}/`]),
  ),
  // Convert GitHub-style alerts (`> [!NOTE]`, `> [!TIP]`, …) into Starlight's
  // `:::note` directives, so they render as Starlight `<Aside>` callouts
  // instead of literal blockquotes with a `[!TIP]` prefix.
  markdown: {
    remarkPlugins: [remarkGithubAdmonitions],
  },
  // The site uses no path aliases. With them on (Astro's default), Vite reads
  // the tsconfig of each importer, up into the folders above: a checkout nested
  // in another one (a git worktree) then fails on that one's references.
  vite: { resolve: { tsconfigPaths: false } },
  integrations: [
    // Render ```mermaid fenced code blocks as diagrams. 100% client-side
    // (no headless browser), so the GitHub Pages `deploy-docs` build is
    // unaffected. MUST come before starlight() so the markdown transform
    // runs first. `autoTheme` follows Starlight's light/dark `data-theme`.
    mermaid({
      autoTheme: true,
    }),
    starlight({
      title: "Checkstack",
      description: "Plugin-based application platform with extensible architecture.",
      // expressive-code (Starlight's syntax-highlighting layer) bundles
      // Shiki's standard languages but does not include `env`. Several
      // pages use ```env fences for .env-style examples, so alias them
      // to `dotenv` (which Shiki ships) instead of falling back to
      // `txt` with a build-time warning.
      expressiveCode: {
        shiki: {
          langAlias: {
            env: "dotenv",
          },
        },
      },
      logo: {
        light: "./src/assets/logo-light.svg",
        dark: "./src/assets/logo-dark.svg",
        replacesTitle: false,
      },
      favicon: "/favicon.svg",
      // Machine-readable docs for AI agents (https://llmstxt.org): serves
      // /checkstack/llms.txt (index), llms-full.txt, llms-small.txt and the
      // custom sets below, generated from the same content on every build.
      plugins: [
        starlightLlmsTxt({
          projectName: "Checkstack",
          description:
            "Self-hosted monitoring platform with a reactive automation engine, dependency-aware SLOs, health checks, incidents, maintenances and status pages.",
          details: llmsTxtDetails,
          customSets: [
            {
              label: "Installation and operations",
              description:
                "installing, configuring, upgrading and troubleshooting a Checkstack deployment",
              paths: [
                "user-guide/installation/**",
                "user-guide/reference/configuration",
                "user-guide/reference/health-probes",
                "user-guide/reference/secret-encryption",
                "user-guide/troubleshooting/**",
                "user-guide/guides/connect-an-mcp-client",
                "user-guide/guides/gitops-quickstart",
              ],
            },
            {
              label: "User guide",
              description:
                "concepts, how-to guides and reference for operators using Checkstack",
              paths: ["user-guide/**"],
            },
            {
              label: "Developer guide",
              description:
                "architecture and plugin development for contributors",
              paths: ["developer-guide/**"],
            },
          ],
          promote: ["index*", "user-guide/installation/**"],
          demote: ["developer-guide/**"],
        }),
      ],
      customCss: ["./src/styles/checkstack.css"],
      social: [
        {
          icon: "github",
          label: "GitHub",
          href: "https://github.com/enyineer/checkstack",
        },
      ],
      components: {
        // Replace the default footer to add a Storybook link.
        Footer: "./src/components/Footer.astro",
      },
      sidebar: [
        { label: "Overview", link: "/" },
        {
          label: "User Guide",
          items: [
            { label: "Welcome", link: "/user-guide/" },
            // Starlight v0.39+ requires an autogenerated group's `autogenerate`
            // config to be wrapped in an `items` array.
            { label: "Installation", collapsed: false, items: [{ autogenerate: { directory: "user-guide/installation" } }] },
            { label: "Concepts",     collapsed: false, items: [{ autogenerate: { directory: "user-guide/concepts" } }] },
            { label: "Guides",       collapsed: true,  items: [{ autogenerate: { directory: "user-guide/guides" } }] },
            { label: "Reference",    collapsed: true,  items: [{ autogenerate: { directory: "user-guide/reference" } }] },
            { label: "Troubleshooting", collapsed: true, items: [{ autogenerate: { directory: "user-guide/troubleshooting" } }] },
          ],
        },
        {
          label: "Developer Guide",
          collapsed: true,
          items: [
            { label: "Welcome", link: "/developer-guide/" },
            { label: "Getting started", items: [{ autogenerate: { directory: "developer-guide/getting-started" } }] },
            { label: "Architecture",    items: [{ autogenerate: { directory: "developer-guide/architecture" } }] },
            // Listed explicitly (not autogenerated) so the generated Backstage
            // plugin docs (scripts/sync-backstage-docs.ts) get a properly
            // labeled "Backstage plugin" subgroup: an autogenerated subfolder
            // is labeled with its raw directory name. Add new integration
            // pages here.
            {
              label: "Integrations",
              collapsed: true,
              items: [
                { slug: "developer-guide/integrations/backstage" },
                { slug: "developer-guide/integrations/backstage-import" },
                { slug: "developer-guide/integrations/backstage-interface" },
                {
                  label: "Backstage plugin",
                  collapsed: true,
                  items: [{ autogenerate: { directory: "developer-guide/integrations/backstage-plugin" } }],
                },
              ],
            },
            { label: "AI platform", collapsed: true, items: [{ autogenerate: { directory: "developer-guide/ai" } }] },
            { label: "Backend",  collapsed: true, items: [{ autogenerate: { directory: "developer-guide/backend" } }] },
            { label: "Frontend", collapsed: true, items: [{ autogenerate: { directory: "developer-guide/frontend" } }] },
            { label: "Common",   collapsed: true, items: [{ autogenerate: { directory: "developer-guide/common" } }] },
            { label: "Security", collapsed: true, items: [{ autogenerate: { directory: "developer-guide/security" } }] },
            { label: "Testing",  collapsed: true, items: [{ autogenerate: { directory: "developer-guide/testing" } }] },
            { label: "Tooling",  collapsed: true, items: [{ autogenerate: { directory: "developer-guide/tooling" } }] },
            { label: "Reference", collapsed: true, items: [{ autogenerate: { directory: "developer-guide/reference" } }] },
            { label: "Examples", collapsed: true, items: [{ autogenerate: { directory: "developer-guide/examples" } }] },
            { label: "Internals", collapsed: true, items: [{ autogenerate: { directory: "developer-guide/internals" } }] },
          ],
        },
        {
          label: "Component library",
          items: [{ label: "Storybook", link: "/storybook/", attrs: { target: "_blank" } }],
        },
      ],
    }),
  ],
});
