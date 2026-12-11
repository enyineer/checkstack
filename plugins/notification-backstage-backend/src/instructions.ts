/**
 * The setup card shown to admins (markdown). Versions are the ones each path
 * needs; the smoke test against Backstage 1.57 confirmed every step.
 */
export const adminInstructions = `
## Backstage

Sends Checkstack alerts to people's Backstage notification inbox. If Backstage's email module is set up, Backstage also emails them, so you don't need SMTP in Checkstack.

| You want | Backstage version |
| --- | --- |
| Alerts in the Backstage inbox (static token) | 1.26 or later (notifications plugin) |
| Suggestions from the catalog, confirmed with a code | 1.26 or later |
| Sign in with Backstage (static client) | 1.57 or later, New Frontend System |
| Sign in with Backstage (Client ID Metadata Document) | 1.48 or later, experimental; Checkstack on a public https URL |

### 1. Let Checkstack call Backstage (all versions)

Add to Backstage \`app-config.yaml\`:

\`\`\`yaml
backend:
  auth:
    externalAccess:
      - type: static
        options:
          token: \${CHECKSTACK_TOKEN}
          subject: checkstack
        accessRestrictions:
          - plugin: notifications
          - plugin: catalog
\`\`\`

Paste the same token below and enter the Backstage **backend** URL. Then use **Sync now** below to check the catalog, and **Send test notification** to check the inbox.

### 2. Keep updates out of email (optional, recommended)

The first alert and the recovery go out under the alert's own topic (\`checkstack.<alert type>\`). Updates in between use \`checkstack.update\` and refresh the same inbox entry. To keep updates out of email (notifications email module):

\`\`\`yaml
notifications:
  processors:
    email:
      filter:
        excludedTopics:
          - checkstack.update
\`\`\`

### 3. How people connect

Checkstack offers the first that works and shows which:

- **Sign in with Backstage** (1.57+ with the New Frontend System and \`@backstage/plugin-auth\`): add Checkstack as a static client and enter its id (and secret, if any) below. Never name the client \`backstage\`: Backstage uses that name as the audience of its own tokens.

  \`\`\`yaml
  auth:
    staticClients:
      - clientId: checkstack
        clientSecret: \${CHECKSTACK_CLIENT_SECRET}   # optional
        clientName: Checkstack
        redirectUris:
          - <the redirect URI shown under Identity>
  \`\`\`

  Instead of a static client you can turn on the Client ID Metadata Document option below (Backstage 1.48+, experimental). Checkstack then serves its own client metadata at \`<Checkstack URL>/api/notification/identity/client-metadata/<channel id>\` and uses that URL as the client id, so Backstage only needs the allow-lists. Backstage fetches such documents only over https from a public host, so Checkstack must be on a public https URL:

  \`\`\`yaml
  auth:
    experimentalClientIdMetadataDocuments:
      enabled: true
      allowedClientIdPatterns:
        - https://checkstack.example.com/api/notification/identity/client-metadata/*
      allowedRedirectUriPatterns:
        - https://checkstack.example.com/api/notification/identity/callback
  \`\`\`

  Then press **Test sign-in**. It does one real round trip; until it passes, people confirm with a code instead.
- **Confirm with a code** (any version): Checkstack suggests a match from the catalog (by verified email, or the field you map under Identity). The person confirms with a 6-digit code sent to their Backstage inbox.
- **Enter manually** (any version): the person types their Backstage user (\`user:default/jane.doe\`); it is confirmed with a code the same way.

Nothing is sent to anyone's Backstage inbox until they connected. Use **Invite people** to remind everyone who has not.
`.trim();

export const userInstructions = `
## Get your alerts in Backstage

Connect your Backstage user once. Depending on your Backstage, you can:

- **Sign in with Backstage**, or
- **confirm the suggestion** Checkstack found for you, with a code sent to your Backstage inbox, or
- **type your Backstage user** (for example \`user:default/jane.doe\`, or just \`jane.doe\`) and confirm it with a code.

Your Backstage user is shown on your Backstage profile page.
`.trim();

export const teamInstructions = `
Pick the team's Backstage group (for example \`group:default/payments\`), or type its entity ref. Backstage delivers each alert to the inbox of every member of the group, and the verification code arrives there too: any member can read it back. The picker searches the catalog with the token from the channel setup.
`.trim();
