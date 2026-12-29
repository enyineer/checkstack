---
title: "Setting up secret encryption"
description: How Checkstack encrypts stored credentials such as API keys and passwords with AES-256-GCM, and how to manage the encryption key.
---

Checkstack automatically encrypts sensitive configuration data (like OAuth client secrets, API keys, database passwords) using AES-256-GCM encryption before storing them in the database.

> [!NOTE]
> This page covers the AES-256-GCM encryption used for `x-secret` config fields (integration connections, the Vault auth credential, the local secret backend). For named secrets referenced via `${{ secrets.NAME }}`, backend selection (local or Vault), and the masking guarantee, see the [Secrets platform](/checkstack/developer-guide/backend/secrets/) reference.

## Managing named secrets

Named secrets live in **Settings > Organization > Secrets**, one list for health checks, automations, integrations, telemetry sources and GitOps.

- **Used by**: each secret shows what references it. References in things you cannot open are counted ("2 items you cannot see") but never named, so a secret is never shown as unused while hidden references remain.
- **Secret detail page**: click a secret's name to open `/settings/secrets/secret/<name>`. It shows where the value is kept, the owning team, when it was created, updated and last replaced, the replacement schedule, and the full list of everything that uses the secret, grouped by kind and linked to each item. Choose **Replace value** there, or change the replacement schedule or delete the secret in the **...** menu. The value is never shown. The page needs the same access as the list.
- **Named Used by chips**: in the list, the Used by column names the items (for example "API probe", "DB check") and collapses the rest into a "+N more" chip that opens a popover listing every item.
- **Delete safety**: before a secret is deleted, Checkstack lists what still uses it, and what uses it stops working when you confirm. Over the API the delete is refused while something uses it, unless you pass `force`.
- **Owning team**: a secret can be owned by a team. Team members with a grant on the secret can change it without the global secrets rule.
- **Replacement schedule**: set "Replace every (days)" to see when a value is due or overdue. Checkstack only reminds you, it does not change the value. For HashiCorp Vault, where values change outside Checkstack, choose **Mark as replaced** after you changed one, otherwise the status stays "Never replaced".

- **Where secrets are kept**: the strip under the page header names the store (the local encrypted store by default, or an external one such as HashiCorp Vault) and, for an external one, whether the last test worked. Choose **Change where secrets are kept** (or **Edit settings** when the store has settings) to open `/settings/secrets/backend/setup`. Pick a store, fill in its settings, and choose **Run test** to try them without saving. You can also save without a test. The local store has no connection, so it has no test.
- **Switching the store**: secrets are not copied or deleted. Your existing secrets stay in the old store but stop resolving, because every `${{ secrets.NAME }}` reference now looks in the new one. A reference fails until a secret with that name exists there, so add the ones you still need (for Vault, see the next section). Switching back makes the old secrets available again, with the teams that own them. The setup page explains this and asks you to tick a confirmation before it saves a switch.

## Keep secrets in HashiCorp Vault

Checkstack reads secrets from a KV version 2 engine and never writes to it. Each secret is one entry in one folder, and its name is the name you use in `${{ secrets.NAME }}`.

1. Put your secrets in the folder. The defaults are the mount `secret`, the folder `checkstack` and the key `value`:

   ```bash
   vault kv put secret/checkstack/DB_PASSWORD value='s3cret'
   ```

   You use this one as `${{ secrets.DB_PASSWORD }}`. A name starts with a letter and has only letters, numbers, dashes and underscores. Other entries and nested folders are left out.

2. Allow Checkstack to read the values and to list the names:

   ```bash
   vault policy write checkstack - <<'POLICY'
   path "secret/data/checkstack/*" { capabilities = ["read"] }
   path "secret/metadata/checkstack/*" { capabilities = ["list"] }
   POLICY
   ```

3. In **Settings > Organization > Secrets**, choose **Change where secrets are kept**, pick **HashiCorp Vault**, fill in the address and how to sign in, and choose **Run test**. The test says how many secrets it found in the folder.

A value you change in Vault is used after at most five minutes. When you change the address or how Checkstack signs in, enter the credential again: the stored one is never sent to another server.

## Required setup

You **must** set an `ENCRYPTION_MASTER_KEY` environment variable before using any features that store secrets.

### Generate a new key

```bash
# Generate a secure random 32-byte key
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### Add to .env

Copy the generated key and add it to your `.env` file:

```bash
ENCRYPTION_MASTER_KEY=<your-generated-key-here>
```

**IMPORTANT:**
- The key MUST be exactly 64 hexadecimal characters (32 bytes)
- Do NOT commit this key to version control
- Use different keys for development, staging, and production
- Keep this key secure - if you lose it, encrypted secrets cannot be recovered

### What gets encrypted?

Every credential you enter in a settings form is encrypted before it is stored, including:
- OAuth client secrets (GitHub, Google, etc.)
- API keys and tokens
- Database passwords in connection strings
- SMTP passwords
- Any other sensitive credentials

### How it works

1. **On Save**: Secrets are automatically encrypted before being stored in the database
2. **On Load**: Secrets are automatically decrypted when retrieved for use
3. **For Frontend**: Secrets are redacted (completely removed) before being sent to the frontend

### Decryption failures fail loud

If a stored secret cannot be decrypted with any configured key (a wrong key, a missing key after rotation, or tampered ciphertext), the read fails closed:

- The whole config read throws a typed `DecryptionError` instead of returning a usable-looking value.
- The failure is logged at error level with the config key and plugin id, but never the secret value or the ciphertext.

This is deliberate. The platform never silently substitutes ciphertext for the real secret, so a broken key is surfaced to you immediately rather than letting a downstream consumer use ciphertext as if it were the secret.

### Security features

- ✅ **AES-256-GCM** encryption (authenticated encryption)
- ✅ **Unique IV per encryption** (prevents pattern analysis)  
- ✅ **Authentication tag verification** (detects tampering)
- ✅ **Automatic encryption/decryption** (transparent to application code)
- ✅ **Secrets never exposed to frontend** (redacted before sending)

### Troubleshooting

**Error: "ENCRYPTION_MASTER_KEY environment variable is required"**

- You haven't set the `ENCRYPTION_MASTER_KEY` in your `.env` file
- Solution: Generate a key and add it to `.env` as shown above

**Error: "ENCRYPTION_MASTER_KEY must be 32 bytes (64 hex characters)"**

- Your key is not the correct length
- Solution: Generate a new key using the command above (it will be the correct length)

### Key rotation

Rotation is non-breaking: single-key setups (only `ENCRYPTION_MASTER_KEY` set) keep working unchanged, and the stored ciphertext format does not change.

During rotation you keep the OLD key available for decryption while NEW secrets are encrypted with the NEW key.

- `ENCRYPTION_MASTER_KEY` is the PRIMARY key. It is used to encrypt every new secret.
- `ENCRYPTION_MASTER_KEY_PREVIOUS` is an optional, ordered, comma-separated list of PREVIOUS keys used only for decryption fallback.

On read, the platform trial-decrypts with the primary key first, then each previous key in order. A value is reported as undecryptable only when every configured key fails.

```env
# After rotating: the new key is primary, the old key is kept for decryption.
ENCRYPTION_MASTER_KEY=<new-64-hex-key>
ENCRYPTION_MASTER_KEY_PREVIOUS=<old-64-hex-key>
```

Each previous key must also be exactly 64 hex characters. You can list more than one (for example `key_b,key_a`) if you have rotated several times; they are tried left to right.

#### Rotate your encryption key

1. Generate a new key:

   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

2. Set the new key as `ENCRYPTION_MASTER_KEY` and move the current key into `ENCRYPTION_MASTER_KEY_PREVIOUS`. Restart the backend. Existing secrets keep decrypting via the previous key; new secrets use the new key.

3. Re-encrypt all stored secrets onto the new primary key:

   ```bash
   ENCRYPTION_MASTER_KEY=<new-key> \
   ENCRYPTION_MASTER_KEY_PREVIOUS=<old-key> \
   DATABASE_URL=postgres://... \
   bun run --filter @checkstack/backend reencrypt-secrets
   ```

   The command reports for each store how many rows it scanned, re-encrypted and skipped, and which ones failed or changed while it ran. It ends with an error when it cannot find a store it expects.

4. When the command says that you can drop the old key, remove `ENCRYPTION_MASTER_KEY_PREVIOUS` (or drop the old key from the list) and restart the backend.

> [!IMPORTANT]
> Do NOT drop the old key until the re-encrypt command says that you can. A failure means at least one value could not be decrypted with any configured key, and dropping the key would make those values permanently unrecoverable.

#### What the re-encrypt command covers

- The local secret store (`secrets` table of the local secrets backend).
- The access tokens and the secret settings of GitOps providers.
- Config-service `x-secret` fields stored in `plugin_configs` (every structurally-encrypted value in the stored JSON).

It does NOT cover secrets held in external backends such as HashiCorp Vault. Those are not encrypted with this key, so rotate them through the external backend's own mechanism.
