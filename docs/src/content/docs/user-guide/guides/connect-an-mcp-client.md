---
title: Connect an AI client over MCP
description: Enable the Checkstack MCP server and connect Claude Code or another MCP client through OAuth, with access limited to your own account.
---

Checkstack can act as a Model Context Protocol (MCP) server, so an AI client such as Claude Code or Claude Desktop can read your incidents, health checks, SLOs, and other monitoring data while you work, and make changes when you ask. The client signs in as a Checkstack user through OAuth and can never do more than that user can do in the UI. This guide walks through enabling the server as an admin and connecting a client.

## Enable the MCP server

You need an account that can manage authentication strategies (`auth.strategies.manage`, part of the admin role).

1. Open **Settings > Organization > AI tools** (`/settings/ai-tools`).
2. Turn on **Let AI tools connect**.
3. Turn on **Let AI tools register themselves** if your clients should do that (Claude Code and Claude Desktop do). Leave **Registrations per address** and **Counting window** under **Advanced** as they are unless many people register from one address.
4. Choose **Most an AI tool may change**: **Nothing** keeps every connection read-only, **Create and change** also allows creating and updating, and **Everything, also delete** (the default) also allows deleting and revoking. This is the most any client may change; the user picks the level for each connection when they approve it. Each client still asks you to approve a change.
5. Click **Save changes**. The **Connect an AI tool** section then shows your address, for example `https://checkstack.example.com/api/ai/mcp`, and the short address for clients that load every tool up front (see [Keep the client's context small](#keep-the-clients-context-small)).

Saving applies to every replica of a multi-pod deployment, no restart needed.

> [!IMPORTANT]
> AI tools can only sign in when `BASE_URL` starts with `https://` or names this machine (`http://localhost:3000`). With another plain `http://` address the switch cannot be turned on, and the message names the address to change. If it is already on, Checkstack starts without the AI tools endpoint and logs an error.

> [!WARNING]
> While dynamic client registration is on, any client that can reach your instance can register itself, limited per IP by the rate limit. A registered client still needs a Checkstack user to sign in and approve it, and it only gets that user's access. You can turn registration off again once your clients have registered: they keep working, and new clients can no longer register.

## Connect your agent

You do not need to be an admin to connect your own agent. Once the server is enabled, open your **Profile** in Checkstack (**Settings > Personal > Profile**) and find the **Connect an AI tool** section. It shows your instance's endpoint and the exact setup for each client below, ready to copy. The examples here use `https://checkstack.example.com/api/ai/mcp`; replace it with your endpoint.

Every client signs in the same way. When it first connects, it opens a browser window:

1. Sign in to Checkstack, if you are not signed in already.
2. Review the consent screen. It names the client and the access it gets.
3. Choose **What may this connection change?**: **None (read-only)** (the default), **Non-destructive (create and update)**, or **All (including delete and revoke)**. The choices stop at the admin ceiling, so an option an admin turned off is not offered. With **None (read-only)**, permissions to change things are left out and not shown. This choice is stored with the connection and applies only to it; reconnect to change it.
4. Click **Allow**. The browser hands the authorization back to the client and you can close the tab.

### Claude Code

Add the server, then run `/mcp` in Claude Code, select `checkstack` and choose **Authenticate**:

```bash
claude mcp add --transport http checkstack https://checkstack.example.com/api/ai/mcp
```

### opencode

Add the server, then sign in:

```bash
opencode mcp add checkstack --url "https://checkstack.example.com/api/ai/mcp?toolset=compact"
opencode mcp auth checkstack
```

### Codex

Add the server to `~/.codex/config.toml`, then run `codex mcp login checkstack` to sign in:

```toml
[mcp_servers.checkstack]
url = "https://checkstack.example.com/api/ai/mcp?toolset=compact"
```

### VS Code

Add the server to `.mcp.json` in your workspace root. VS Code asks you to authenticate when it starts the server:

```json
{
  "mcpServers": {
    "checkstack": {
      "type": "http",
      "url": "https://checkstack.example.com/api/ai/mcp?toolset=compact"
    }
  }
}
```

### Claude on the web and desktop

In Claude, open **Customize -> Connectors**, choose **Add**, then **Add custom connector**. Paste the endpoint URL with `?toolset=compact` appended (see [Keep the client's context small](#keep-the-clients-context-small)), pick **OAuth** as the sign-in method, and click **Connect** on the new connector to sign in.

```text
https://checkstack.example.com/api/ai/mcp?toolset=compact
```

> [!NOTE]
> Claude connects to custom connectors from the internet, so this only works when your Checkstack instance is publicly reachable over HTTPS on port 443, with **Allow dynamic client registration** turned on.

### Other clients

Any MCP client that supports OAuth and the Streamable HTTP transport connects the same way: give it the endpoint URL. It discovers the sign-in server from the endpoint. Use the compact endpoint (`?toolset=compact`) unless the client loads tool definitions only when it needs them.

## Keep the client's context small

Checkstack offers several hundred tools. Some clients put the definition of every tool they are offered into the model's context before you type anything, which can use tens of thousands of tokens on every conversation. Append `?toolset=compact` to the endpoint URL for those clients:

```text
https://checkstack.example.com/api/ai/mcp?toolset=compact
```

The compact toolset lists only a few core tools. The agent finds the rest with `ai_findTools` and calls them through `ai_callTool` (reads) or `ai_callWriteTool` (changes), so it can still do everything, with the same access and approvals. Your client asks you to approve `ai_callWriteTool` calls like any other change.

Claude Code loads tool definitions only when it needs them, so it works best with the plain endpoint. Use the compact toolset for Claude on the web and desktop, opencode, Codex, VS Code, and any other client whose context fills up as soon as you connect Checkstack. The **Connect an AI tool** section on your Profile already gives each client the right URL, and **Settings > Organization > AI tools** shows both addresses.

## What the client can access

- Access is the intersection of the granted scopes and your own access, including what your teams give you, re-checked on every call. The limits hold wherever the client uses its token, also on the REST API.
- A client can never change your password or email address, your sessions and tokens, where you are notified or who is in a team, whatever level you pick. Do these in Checkstack yourself.
- Your roles stay in charge. If an admin removes one of your roles, the client loses that access immediately.
- Reads run as soon as the client asks. Changes run when you approve them in your client, and are recorded in the AI audit log as coming from MCP. The write level you pick on the consent screen caps what the connection can change (read-only, non-destructive, or all), and the admin setting **Most an AI tool may change** caps that again: the connection gets the lower of the two. A token that only has the read scope never sees tools that change data.
- The client also offers your AI skills as prompts and the documentation as resources.
- Turning **Let AI tools connect** off cuts off every connected client at once (their tokens stop working) and stops new sign-ins. Turning it back on restores clients whose tokens have not expired.

## Token lifetimes

A client holds a short-lived access token and a refresh token. By default the access token lasts 1 hour and the refresh token 30 days. The refresh token is sliding: each refresh issues a new one with a fresh lifetime, so a client you use regularly stays connected, and one left unused for the whole refresh lifetime must sign in again.

A client that requested `offline_access` keeps its refresh token after you sign out of the browser you approved it in. Without `offline_access`, the client's tokens end with that browser session.

To change the lifetimes, set **Access lifetime** (5 minutes to 24 hours) and **Stay-connected lifetime** (1 hour to 365 days) under **Advanced** on the **AI tools** page and click **Save changes**. New lifetimes apply to tokens issued after saving.

## Disconnect a client

- **Yourself:** open your **Profile**, find the client under **Sessions and connected apps**, and click **Disconnect**. Its access and refresh tokens stop working immediately.
- **For everyone (admins):** delete the client in the **Connected clients** table on the **AI tools** page.

See [Manage sessions and connected apps](/checkstack/user-guide/guides/manage-sessions-and-connected-apps/) for details.

## Troubleshooting

- **The client says the server needs authentication but never opens a browser.** Check that the MCP server is enabled and that `BASE_URL` matches the address the client uses: the client discovers the sign-in server from `<BASE_URL>/.well-known/oauth-protected-resource/api/ai/mcp`.
- **Registration fails with a rate-limit error.** Wait for the window to pass or raise **Registrations per IP**.
- **Registration fails because it is not allowed.** Turn on **Allow dynamic client registration**, register the client, and turn it off again if you like.

For the protocol details, see the developer guide pages on the [MCP server](/checkstack/developer-guide/ai/mcp-server/) and [OAuth and scopes](/checkstack/developer-guide/ai/oauth-and-scopes/).
