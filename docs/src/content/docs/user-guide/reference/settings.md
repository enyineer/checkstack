---
title: "Settings pages"
description: "Every page under Settings, grouped into Personal, Organization, Platform and Installation, with what each one controls and who sees it."
---

Settings collects everything you configure in Checkstack under `/settings`, in three groups and one page about the installation. **Personal** pages change only your own account. **Organization** pages are for admins and team managers. **Platform** pages are for the people who operate the instance. **Settings show only what you can change.** An Organization or Platform page appears in the settings menu and in search only when you can change something on it: you hold its manage permission, or a team gives you the right to change what it lists (an owner, editor or creator role, or managing a team). A person who can only read the data, such as a Viewer, does not see the page. Typing its address shows "Access denied" with who can change it. Reading still works where the data is used, for example secret pickers in forms and sync status on systems. If you are a member of a team but cannot manage it, **Settings > Personal > Profile** lists your teams and your role in each. The server still checks every change.

## Find a setting

- Open **Settings** at the bottom of the sidebar. While you are in Settings, the sidebar shows the settings pages instead of the app: **Back to app** at the top returns you to where you were, then the search box and the groups and pages. Type in the search box to filter pages, sections and individual fields. On a phone, open the menu for the page list; the search box is at the top of the page.
- Press `Cmd/Ctrl+K` anywhere and type what you want to change (for example `replace`, `dark mode` or `sync`). Settings results show the breadcrumb and open the right section directly.
- Every section has its own address, so you can bookmark or share a deep link such as `/settings/access/roles` or `/settings/telemetry/log-streams`.

On a page with several sections, the sections appear as tabs at the top; each tab changes the address.

## Personal

| Page | Address | What it controls |
| --- | --- | --- |
| Profile | `/settings/profile` | Your name, email and password, sessions and connected apps, how to connect an AI tool, and the teams you belong to |
| Notification settings | `/settings/notifications` | Your delivery channels, delivery schedule, linked chat accounts and everything you follow (the **Following** section) |
| Appearance | `/settings/appearance` | Theme (light, dark, system), density, time zone, Reduce motion, and restoring dismissed tips |
| API tokens | `/settings/api-tokens` | [Personal access tokens](/checkstack/user-guide/reference/personal-access-tokens/) that act as you |
| Developer tools | `/settings/developer` | The REST API reference and the GitOps file reference |

## Organization

| Page | Address | What it controls |
| --- | --- | --- |
| Teams and access | `/settings/access` | Teams, users, roles, what visitors who are not signed in see, applications (API keys) and an access checker |
| Sign-in | `/settings/sign-in` | Sign-in methods and registration |
| AI tools | `/settings/ai-tools` | Whether tools like Claude Code may connect, the most they may change, and the connected clients |
| Announcements | `/settings/announcements` | Banners shown to every signed-in user. **New announcement** (`/settings/announcements/new`) and each row's edit action (`/settings/announcements/<id>/edit`) open the announcement editor: the message and severity, where it shows and for whom, the schedule, and a live preview of the banner and the Home card |
| Secrets | `/settings/secrets` | Every secret with its owning team, when its value was last replaced and what uses it, filters with counts, and a line that says where secrets are kept and links to the page that changes it |
| Integrations | `/settings/integrations` | Accounts Checkstack uses to talk to other tools, for example Jira |
| GitOps | `/settings/gitops` | Git providers and the sync status of GitOps-managed objects |
| Notification routing | `/settings/notification-routing` | Organization delivery channels, retention and deliveries |
| Backstage | `/settings/backstage` | The Backstage import preview, team sync and identity matching (**Setup**), and the review of links between components and systems (**Links**). Shown when the Backstage plugin is installed |
| Telemetry | `/settings/telemetry` | Telemetry sources and the log, metric and trace stream lists |
| Wall links | `/settings/wall-links` | Read-only links that show Home's wall screen or one dashboard without signing in (see [Wall links for TVs and dashboards](/checkstack/user-guide/guides/wall-links/)) |

> [!NOTE]
> Secrets used by GitOps providers are managed on the Secrets page. Open it filtered with `/settings/secrets?usedBy=gitops`; the old GitOps **Secrets** tab redirects there.

On **Secrets**, the **Used by** column names the health checks, automations, integrations or GitOps providers that reference each secret (with "+N more" and a popover for the rest). Click a secret's name to open its detail page with the full usage list, when it is due for replacement, and actions. Use the filters to show secrets that are due for replacement or unused. Deleting a secret that is still in use asks for confirmation and lists the references that will break.

## Platform

| Page | Address | What it controls |
| --- | --- | --- |
| Queue and cache | `/settings/queue-and-cache` | Where background jobs wait and where short-lived copies of data are kept, with their live state |
| Plugins | `/settings/plugins` | Installed plugins, installing new ones and the plugin event log |
| Satellites | `/settings/satellites` | Remote agents that run health checks from other networks |
| Script packages | `/settings/script-packages` | npm packages scripts may import, and **Script safety**: what scripts may reach, see and use on the servers |
| Storage | `/settings/storage` | Where Checkstack keeps files: the place for small and for large files (PostgreSQL, a local folder or S3-compatible storage), a connection test, usage per feature, moving files and clean-up. See [Choose where Checkstack stores files](/checkstack/user-guide/guides/configure-storage/) |
| Search and navigation statistics | `/settings/findability` | Which searches find nothing and which pages are hard to reach. Off by default (see [Search and navigation statistics](/checkstack/user-guide/reference/findability-telemetry/)) |
| Health check settings | `/settings/health-checks` | Defaults every health check uses unless it sets its own: the notification default (**Stay quiet when a system improves but is not yet healthy**, saved as soon as you switch it), and the built-in status thresholds and run history retention, shown read-only |

## Installation

| Page | Address | What it shows |
| --- | --- | --- |
| About this installation | `/settings/about` | The release, the number of plugins and the plugins you installed, for everyone. Administrators also see the **Updates** tab (`/settings/about/updates`, whether Checkstack looks for a newer release) and the **Usage reports** tab (`/settings/about/usage-reports`, what anonymous usage data is shared, with a preview of the next report; see [Usage reports](/checkstack/user-guide/reference/usage-reporting/)) |

Open it from the settings navigation or from **About this installation** in the account menu.

## Old addresses

Addresses from earlier versions keep working and redirect to the new pages, keeping the query string. For example:

```text
/auth/settings?tab=roles        -> /settings/access/roles
/infrastructure/config?tab=cache -> /settings/queue-and-cache/cache
/gitops/kinds                   -> /settings/developer/kind-registry
/settings/telemetry-sources     -> /settings/telemetry
/health-checks?tab=configure    -> /settings/health-checks
/settings/updates               -> /settings/about/updates
/settings/usage-reporting       -> /settings/about/usage-reports
/settings/backstage-setup       -> /settings/backstage/setup
/settings/backstage-links       -> /settings/backstage/links
/settings/secrets/<name>        -> /settings/secrets/secret/<name>
/settings/integrations/<id>     -> /settings/integrations/provider/<id>
```
