---
title: "Send alerts to Backstage"
description: "Deliver Checkstack alerts to people's Backstage notification inbox and let each person connect their Backstage user by sign-in or code."
---

The Backstage channel puts Checkstack alerts in each person's Backstage notification inbox. If Backstage's email module is set up, Backstage also emails them, so Checkstack needs no SMTP server. Every person connects their own Backstage user once; nothing is sent to anyone's inbox before that.

## Which Backstage you need

| You want | Backstage version |
| --- | --- |
| Alerts in the Backstage inbox (static token) | 1.26 or later (notifications plugin) |
| Suggestions from the catalog, confirmed with a code | 1.26 or later |
| Sign in with Backstage (static client) | 1.57 or later, with the New Frontend System and `@backstage/plugin-auth` |
| Sign in with Backstage (Client ID Metadata Document) | 1.48 or later, experimental; Checkstack on a public https URL |

Every path below the first is optional. With only the static token, people type their Backstage user and confirm it with a code sent to their inbox.

## Set up the channel (admins)

### 1. Let Checkstack call Backstage

Create a long random token and add it to Backstage `app-config.yaml`:

```yaml
backend:
  auth:
    externalAccess:
      - type: static
        options:
          token: ${CHECKSTACK_TOKEN}
          subject: checkstack
        accessRestrictions:
          - plugin: notifications
          - plugin: catalog
```

In Checkstack open **Settings > Organization > Notification routing > Delivery channels**, choose **Set up** on the **Backstage** row, enter the Backstage **backend** URL, paste the token and turn on **Use this channel**. The catalog access lets Checkstack check typed addresses and make suggestions; drop it if you want neither.

> [!NOTE]
> A Backstage on a private network (`10.x`, `192.168.x`) works. Loopback (`localhost`, `127.0.0.1`), link-local and cloud-metadata addresses are refused (SSRF protection), so use a hostname or IP that Checkstack reaches over the network.

### 2. Keep updates out of email (recommended)

Every Checkstack notification carries a Backstage `topic`:

- The first alert and the recovery use the alert's own topic, `checkstack.<plugin id>.<alert id>`, for example `checkstack.healthcheck.health`, `checkstack.incident.incidents` or `checkstack.maintenance.maintenance`.
- Updates in between use the fixed topic `checkstack.update` and refresh the same inbox entry (Checkstack sends the incident's collapse key as the Backstage `scope`).

Backstage's email processor compares a topic with `excludedTopics` by exact, case-sensitive match and supports no wildcard: `checkstack.*` matches nothing. To keep updates out of email, list the exact update topic:

```yaml
notifications:
  processors:
    email:
      filter:
        excludedTopics:
          - checkstack.update
```

The first alert and the recovery keep their own topic, so they are still emailed. To silence a whole alert type, list its exact topic too (for example `checkstack.healthcheck.health`); to silence every Checkstack email, list each alert topic you use.

### 3. Choose how people connect

Checkstack offers the first path that works and tells people which.

**Sign in with Backstage (static client).** Register Checkstack as a static OAuth client. Copy the redirect URI from the channel's **How people connect** block:

```yaml
auth:
  staticClients:
    - clientId: checkstack
      clientName: Checkstack
      clientSecret: ${CHECKSTACK_CLIENT_SECRET}   # optional
      redirectUris:
        - https://checkstack.example.com/api/notification/identity/callback
```

Enter the client id (and secret, if any) in the channel configuration. Do not call the client `backstage`: that is the audience of Backstage's own tokens. Then press **Test sign-in**. It does one real round trip with your own Backstage user; until it passes, people confirm with a code instead.

**Sign in with Backstage (Client ID Metadata Document, experimental).** Leave the client id empty and turn on the Client ID Metadata Document option. Checkstack serves its client metadata at `https://<checkstack>/api/notification/identity/client-metadata/<channel id>` and uses that URL as the client id, so Backstage only needs allow-lists:

```yaml
auth:
  experimentalClientIdMetadataDocuments:
    enabled: true
    allowedClientIdPatterns:
      - https://checkstack.example.com/api/notification/identity/client-metadata/*
    allowedRedirectUriPatterns:
      - https://checkstack.example.com/api/notification/identity/callback
```

Backstage fetches the document only over https from a host that resolves to a public address, so this path does not work for a Checkstack on a private network. Press **Test sign-in** here too.

**Suggestions from the catalog.** Under **Suggestions from the Backstage directory** choose what to match on:

- **Verified email** (default): a catalog user whose `spec.profile.email` equals a person's verified Checkstack email is suggested to that person. They confirm with a code sent to that Backstage inbox.
- **Sign-in account id**: match a catalog field (for example the annotation `acme.com/ldap-uid`) to the account id of a sign-in provider such as `ldap`. If your directory sets both values, you can vouch for the mapping: people then turn it on without a code.
- **Off**: no suggestions. People sign in or type their user.

Unverified emails and directory placeholders (for example `jane@ldap.local`) are never matched. When several people match one Backstage user, nobody gets that suggestion and the conflict is listed under **Coverage**.

### 4. Check and invite

**Sync now** re-reads the catalog (it also runs daily) and shows how many people are connected, waiting to confirm, paused or not found, plus the last error if Backstage could not be reached. **Send test notification** on your own channel checks the inbox path. **Invite people** sends an in-app message to everyone who has not connected yet, with their suggestion if one was found. Nothing is sent to Backstage.

## Connect your Backstage user (everyone)

Open **Settings > Personal > Notification settings > Your channels** and find **Backstage**:

- **We found you in Backstage as `user:default/jane.doe`**: choose **Turn on** (you get a 6-digit code in your Backstage inbox; type it in Checkstack), **Not me**, or **Later**.
- **Sign in with Backstage**: one click, then you are connected. Finish it in the browser you started in, while you are signed in to Checkstack; otherwise nothing is connected and you are asked to start again.
- **Enter your Backstage user**: type `user:default/jane.doe` (or just `jane.doe`) and confirm with the code from your Backstage inbox.

Your Backstage user is shown on your Backstage profile page. If the card says **Email not verified**, Checkstack cannot suggest a match by email yet: sign in once with your company login, or ask an admin. **Disconnect** stops delivery right away.

If Backstage stops listing your user, or lists it for someone else, the card shows **Paused** with the reason and nothing is sent. It resumes on its own only when your user is back within a week and nobody else connected it meanwhile. Otherwise you confirm it again.

## Send a team's alerts to its Backstage group

A team manager can also point a team's alerts at a Backstage group, so everyone in the group gets them in their Backstage inbox. Under **Settings > Teams and access > Teams**, open the team, click **New channel**, choose **Backstage** and pick the group (the picker searches the catalog with the channel's token) or type its ref, for example `group:default/payments`. A member of the group reads the 6-digit code in their Backstage inbox and you type it to verify the channel. See [Send a team's alerts to a shared channel](/checkstack/user-guide/guides/team-channels/).

## Upgrading from an earlier release

- A Backstage user you saved in the channel settings keeps receiving alerts.
- People who saved nothing used to get alerts at a user guessed from their email. That guess is not used anymore: it stays active only when the catalog confirms it for that person's verified email. Everyone else sees a suggestion and an in-app prompt.
- If Backstage cannot be reached during the upgrade, nothing changes and the check retries.
- The channel setting **Default entity prefix** is now **Legacy entity prefix** and only affects that one-time upgrade check.
