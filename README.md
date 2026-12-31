<p align="center">
  <h1 align="center">🏁 Checkstack</h1>
  <p align="center">
    <strong>Monitoring that doesn't just alert. It reacts.</strong>
  </p>
</p>

![Checkstack Logo](assets/logo/checkstack-logo.jpg)

<p align="center">
  <img src="https://img.shields.io/badge/status-beta-orange?style=flat-square" alt="Beta Status" />
  <img src="https://img.shields.io/badge/runtime-bun-f9f1e1?style=flat-square&logo=bun" alt="Bun Runtime" />
  <img src="https://img.shields.io/badge/database-postgresql-336791?style=flat-square&logo=postgresql" alt="PostgreSQL" />
  <img src="https://img.shields.io/badge/license-ELv2-blue?style=flat-square" alt="Elastic License 2.0" />
</p>

Checkstack is a self-hosted, source-available monitoring platform. It runs health checks, ingests your metrics, logs and traces, tracks SLOs and anomalies, and turns what it sees into incidents, notifications, status pages and automated workflows. Everything you can do in the UI, an AI agent can do too: the built-in assistant and any MCP client (such as Claude Code) work through the same tools, permissions and validation as you. It runs as N horizontally-scaled pods over one PostgreSQL database and is extensible end to end through plugins.

📚 **Documentation: [enyineer.github.io/checkstack](https://enyineer.github.io/checkstack/)**

> [!WARNING]
> Checkstack is in **beta**. Breaking changes can happen but are rare, and some plugins are still alpha. Please report issues in the [issue tracker](https://github.com/enyineer/checkstack/issues).

![Home: what needs attention now](assets/screenshots/home-triage.png)

## Highlights

- **🤖 Full AI parity.** The built-in AI assistant and the [MCP server](https://enyineer.github.io/checkstack/user-guide/guides/connect-an-mcp-client/) expose one shared tool registry, so an agent can discover, build and change anything you can in the UI. Every call runs as the signed-in user with exactly their access, and changes are validated as a whole draft and shown as a summary or diff you approve.
- **📊 Custom dashboards.** Build Grafana-style [system and home dashboards](https://enyineer.github.io/checkstack/user-guide/concepts/system-dashboards/) from health checks, SLOs, and metric, log and trace streams, then make one your home page. Or ask an agent: "build a dashboard for the checkout service with latency, errors and its logs".
- **⚡ Reactive automations.** Wire health, incident, SLO and dependency events to ordered [workflows](https://enyineer.github.io/checkstack/user-guide/concepts/automations/) with real control flow, dwells and rate windows. Actions open incidents, notify, call integrations (Jira, Teams, Webex, webhooks) or run sandboxed TypeScript.
- **📈 Dependency-aware SLOs.** [SLOs](https://enyineer.github.io/checkstack/user-guide/concepts/slo/) know why a system was down, so an upstream outage does not burn your error budget. Burn-rate alerts feed straight into automations.

## Everything else

| Area | What you get |
|------|--------------|
| [Health checks](https://enyineer.github.io/checkstack/user-guide/concepts/health-checks/) | HTTP, TCP, DNS, TLS, ping, PostgreSQL, MySQL, Redis, gRPC, SSH, SNMP, containers, Jenkins, RCON and scripts, with pluggable collectors and assertions, run per [environment](https://enyineer.github.io/checkstack/user-guide/concepts/environments/) |
| Telemetry streams | [Metric](https://enyineer.github.io/checkstack/user-guide/concepts/metric-streams/), [log](https://enyineer.github.io/checkstack/user-guide/concepts/log-streams/) and [trace](https://enyineer.github.io/checkstack/user-guide/concepts/signals-explorer/) streams over OTLP (plus Prometheus scrape for metrics), assertable as health checks |
| [Anomaly detection](https://enyineer.github.io/checkstack/user-guide/concepts/anomaly-detection/) | Learned baselines flag spikes and drift before a hard threshold breaks |
| [Incidents](https://enyineer.github.io/checkstack/user-guide/concepts/incidents/) and [maintenance](https://enyineer.github.io/checkstack/user-guide/concepts/maintenances/) | Timelines, affected systems, scheduled windows, and realtime updates |
| [Status pages](https://enyineer.github.io/checkstack/user-guide/guides/serve-a-status-page-on-a-custom-domain/) | Public pages, isolated from the admin UI, on your own domain |
| [Catalog](https://enyineer.github.io/checkstack/user-guide/concepts/systems-and-groups/) | Systems, groups, owners and an interactive dependency map |
| [Backstage](https://enyineer.github.io/checkstack/developer-guide/integrations/backstage/) | [Plugins for Backstage](https://github.com/enyineer/checkstack-backstage) show health, problems, incidents, maintenance and SLOs on entity pages and the home page, as the signed-in person; Checkstack imports catalog entities, syncs owner groups to teams and links Backstage users to accounts |
| [Notifications](https://enyineer.github.io/checkstack/user-guide/concepts/notifications/) | Email, Slack, Teams, Webex, Discord, Telegram, Gotify, Pushover, webhooks and in-app |
| [GitOps](https://enyineer.github.io/checkstack/user-guide/concepts/gitops/) | Declare systems, checks, SLOs, automations and more as YAML in GitHub or GitLab |
| [Teams and access](https://enyineer.github.io/checkstack/user-guide/concepts/teams-and-access/) | Roles (RBAC) plus per-resource team grants (ReBAC); SAML, LDAP, GitHub OAuth and API keys |
| [Satellites](https://enyineer.github.io/checkstack/user-guide/concepts/satellites/) | Lightweight agents run checks from other regions and private networks |
| [Plugins](https://enyineer.github.io/checkstack/developer-guide/getting-started/plugin-development/) | Add check types, collectors, notification channels, integrations, automation actions and UI |

## Quick start

You need Docker with the Compose plugin and `openssl`. This runs Checkstack and PostgreSQL on `http://localhost:3000`:

```bash
mkdir checkstack && cd checkstack
curl -fsSLO https://raw.githubusercontent.com/enyineer/checkstack/main/docker-compose.yml
# Seccomp profile the compose file mounts for the script sandbox
curl -fsSL --create-dirs -o deploy/seccomp/checkstack-userns.json \
  https://raw.githubusercontent.com/enyineer/checkstack/main/deploy/seccomp/checkstack-userns.json
cat > .env << EOF
POSTGRES_USER=checkstack
POSTGRES_PASSWORD=$(openssl rand -hex 24)
POSTGRES_DB=checkstack
ENCRYPTION_MASTER_KEY=$(openssl rand -hex 32)
BETTER_AUTH_SECRET=$(openssl rand -base64 32)
BASE_URL=http://localhost:3000
EOF
docker compose up -d
```

Open `http://localhost:3000` and create the first admin account. Back up `.env`: without `ENCRYPTION_MASTER_KEY` your stored secrets can't be decrypted. For production (pinned versions, reverse proxy, Kubernetes), follow the [installation guide](https://enyineer.github.io/checkstack/user-guide/installation/).

### Let an AI agent install it

The docs are published as [`llms.txt`](https://enyineer.github.io/checkstack/llms.txt), so a coding agent such as Claude Code, Codex or Cursor can install Checkstack for you. Paste this prompt into your agent:

```text
Install Checkstack (https://github.com/enyineer/checkstack) on this machine with Docker Compose.
Read https://enyineer.github.io/checkstack/llms.txt first and follow the
"Installation and operations" docs it links to. Generate all secrets with
openssl, never use example values. Ask me which URL I will use to reach
Checkstack and set BASE_URL to exactly that. When it is healthy, give me the
onboarding URL so I can create the admin account myself.
```

Once it is running, [connect the same agent over MCP](https://enyineer.github.io/checkstack/user-guide/guides/connect-an-mcp-client/) to operate Checkstack from your editor.

## Contributing

See the [contributing guide](./CONTRIBUTING.md) and the [developer guide](https://enyineer.github.io/checkstack/developer-guide/).

## License

Checkstack is licensed under the [Elastic License 2.0](LICENSE.md): free to use, modify and build on, but not to offer as a managed service. For a commercial license to run Checkstack as a SaaS, [contact us](mailto:hi@enking.dev).
