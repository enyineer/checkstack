import { type NotificationFailureKind, htmlMessageFormat, notificationStrategyExtensionPoint, type NotificationDeliveryResult, type NotificationDigestSendContext, type NotificationSendContext, type NotificationStrategy } from "@checkstack/notification-backend-api";
import {
  createBackendPlugin,
  resolveOutboundCaIf,
  withDecryptedField,
  withTrustCheckstackCertificates,
} from "@checkstack/backend-api";
import { z } from "zod";
import { createTransport, type Transporter } from "nodemailer";
import type SMTPTransport from "nodemailer/lib/smtp-transport";
import { pluginMetadata } from "./plugin-metadata";
import { DEFAULT_PRIMARY_COLOR, resolvePrimaryColor } from "./layout-colors";
import {
  buildDigestEmail,
  buildEmailMessage,
  buildFromHeader,
  buildThreadHeaders,
  generateMessageId,
} from "./message";
import {
  egressErrorText,
  defineForm,
  field,
  Versioned,
  configString,
  configNumber,
  configBoolean,
  secret,
  migrationChain,
} from "@checkstack/common";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SMTP Configuration Schema
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * SMTP configuration schema with versioning support.
 * Uses configString with x-secret for sensitive fields.
 */
const SMTP_FORM_SECTIONS = [
      { id: "connection", title: "Connection", description: "The mail server Checkstack sends through." },
      {
        id: "auth",
        title: "Authentication",
        description: "The account Checkstack signs in with, if your server requires one.",
      },
      { id: "sender", title: "Sender", description: "How the sender shows up in your users' inboxes." },
    ] as const;

const smtpConfigSchemaV1 = defineForm(
  z.object({
    host: field.ui(configString({ "x-destination": true }).max(253).optional(), {
      label: "Mail server",
      description: "The address of your mail server, for example smtp.example.com.",
      placeholder: "smtp.example.com",
      section: "connection",
    }),
    port: field.ui(configNumber({ "x-destination": true }).int().min(1).max(65_535).default(587), {
      label: "Port",
      description: "587 (the secure upgrade most servers use) or 465 (secure from the first byte).",
      section: "connection",
    }),
    secure: field.ui(configBoolean({}).default(false), {
      label: "Use TLS from the start",
      description: "Turn on for port 465. Leave off for port 587, which upgrades to a secure connection after connecting.",
      section: "connection",
    }),
    username: field.ui(secret().max(512).optional(), {
      label: "Username",
      description: "Leave empty when your server accepts mail without signing in.",
      section: "auth",
    }),
    password: field.ui(secret().max(4096).optional(), {
      label: "Password",
      description: "Stored encrypted. Leave empty when your server accepts mail without signing in.",
      section: "auth",
    }),
    fromAddress: field.ui(configString({}).email().max(320).optional(), {
      label: "From address",
      description: "The address emails come from. It must be valid for your mail server.",
      placeholder: "checkstack@example.com",
      section: "sender",
    }),
    fromName: field.ui(configString({}).max(256).optional(), {
      label: "From name",
      description: "The name shown next to the address.",
      placeholder: "Checkstack",
      section: "sender",
    }),
  }),
  { sections: SMTP_FORM_SECTIONS },
).schema;

/** A team's shared mailbox or mailing list. */
const smtpTeamAddressSchema = defineForm(
  z.object({
    email: field.ui(z.string().email().max(320), {
      label: "Email address",
      description: "The team's shared mailbox or mailing list",
      placeholder: "team@example.com",
      section: "mailbox",
    }),
  }),
  {
    sections: [
      {
        id: "mailbox",
        title: "Team mailbox",
        description: "Where the team's alerts are emailed.",
      },
    ],
  },
).schema;
type SmtpTeamAddress = z.infer<typeof smtpTeamAddressSchema>;

/**
 * SMTP configuration V2: adds `trustCheckstackCertificates` (default on),
 * which merges the platform's Trusted certificates with the system roots for
 * the connection to the mail server.
 */
const smtpConfigSchemaV2 = defineForm(
  smtpConfigSchemaV1.extend({
    trustCheckstackCertificates: field.ui(configBoolean({}).default(true), {
      label: "Trust Checkstack's certificates",
      description:
        "Also trust the certificates added under Settings > Outbound network > Trusted certificates when connecting to the mail server. The system root certificates stay trusted.",
      section: "connection",
    }),
  }),
  { sections: SMTP_FORM_SECTIONS },
).schema;

/**
 * SMTP configuration V3: the username is a plain field (an admin can read back
 * which account is configured); only the password stays secret.
 */
const smtpConfigSchemaV3 = defineForm(
  smtpConfigSchemaV2.extend({
    username: field.ui(configString({}).max(512).optional(), {
      label: "Username",
      description: "Leave empty when your server accepts mail without signing in.",
      section: "auth",
    }),
  }),
  { sections: SMTP_FORM_SECTIONS },
).schema;

type SmtpConfig = z.infer<typeof smtpConfigSchemaV3>;

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Email Layout Configuration Schema (Admin-Customizable)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Layout configuration for email styling.
 * Admins can customize branding via the settings UI.
 */
const smtpLayoutConfigSchemaV1 = defineForm(
  z.object({
    logoUrl: field.ui(configString({}).url().max(2048).optional(), {
      label: "Logo URL",
      description: "A picture shown at the top of emails. It is shown up to 200 pixels wide.",
      placeholder: "https://example.com/logo.png",
      section: "branding",
    }),
    primaryColor: field.ui(
      configString({ "x-color": true }).max(64).default(DEFAULT_PRIMARY_COLOR),
      {
        label: "Button color",
        description: "Color of the buttons, as a hex code. Defaults to near-black; links are always blue.",
        section: "branding",
      },
    ),
    accentColor: field.ui(configString({ "x-color": true }).max(64).optional(), {
      label: "Accent color",
      description: "Accent color for buttons (overrides the button color)",
      section: "branding",
      advanced: true,
    }),
    footerText: field.ui(
      configString({}).max(1000).default("This is an automated notification."),
      {
        label: "Footer text",
        description: "The last line of every email.",
        section: "branding",
      },
    ),
  }),
  {
    sections: [
      {
        id: "branding",
        title: "Email branding",
        description: "How notification emails look.",
      },
    ],
  },
).schema;

type SmtpLayoutConfig = z.infer<typeof smtpLayoutConfigSchemaV1>;

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SMTP Strategy Implementation
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/** What `sendMail` is given; the test seam captures exactly this. */
export interface SmtpMailOptions {
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
  messageId: string;
  inReplyTo?: string;
  references?: string;
}

/** The slice of a nodemailer transporter the strategy uses (a test seam). */
export interface SmtpTransportLike {
  sendMail: (options: SmtpMailOptions) => Promise<{ messageId?: string }>;
}

type SmtpTransportFactory = (
  config: SmtpConfig,
) => SmtpTransportLike | Promise<SmtpTransportLike>;

const smtpErrorSchema = z.object({
  code: z.string().optional(),
  responseCode: z.number().optional(),
});

/**
 * An SMTP server answers 5xx when it will never take the message (an unknown
 * mailbox, a refused sender or login) and 4xx when it may later (greylisting).
 */
export function smtpFailure({ error }: { error: unknown }): NotificationFailureKind {
  const parsed = smtpErrorSchema.safeParse(error);
  if (!parsed.success) return "retryable";
  const { code, responseCode = 0 } = parsed.data;
  return code === "EAUTH" || (responseCode >= 500 && responseCode < 600)
    ? "permanent"
    : "retryable";
}

/**
 * The nodemailer options for ONE delivery. The trusted CA list (system roots
 * plus the Trusted certificates) is resolved per delivery, never cached, so a
 * certificate added in the UI applies without a restart; a failing provider
 * degrades to nodemailer's default trust.
 */
export async function buildSmtpTransportOptions({
  config,
}: {
  config: SmtpConfig;
}): Promise<SMTPTransport.Options> {
  const ca = await resolveOutboundCaIf({
    trust: config.trustCheckstackCertificates,
  });
  return {
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: config.username
      ? {
          user: config.username,
          pass: config.password,
        }
      : undefined,
    ...(ca === undefined ? {} : { tls: { ca } }),
  };
}

const defaultTransportFactory: SmtpTransportFactory = async (config) =>
  createTransport(
    await buildSmtpTransportOptions({ config }),
  ) as Transporter as SmtpTransportLike;

function resolveLayout({
  layoutConfig,
}: {
  layoutConfig: SmtpLayoutConfig | undefined;
}) {
  return {
    logoUrl: layoutConfig?.logoUrl,
    primaryColor: resolvePrimaryColor({
      primaryColor: layoutConfig?.primaryColor,
    }),
    accentColor: layoutConfig?.accentColor,
    footerText: layoutConfig?.footerText,
  };
}

async function deliverMail({
  createTransportFor,
  strategyConfig,
  contact,
  message,
  thread,
}: {
  createTransportFor: SmtpTransportFactory;
  strategyConfig: SmtpConfig;
  contact: string;
  message: { subject: string; text: string; html: string };
  thread: NotificationSendContext<SmtpConfig>["notification"]["thread"];
}): Promise<NotificationDeliveryResult> {
  if (!strategyConfig.host || !strategyConfig.fromAddress) {
    return {
      ok: false,
      failure: "permanent",
      error: "Email is not set up yet. An admin needs to enter the mail server and the from address.",
    };
  }
  const transporter = await createTransportFor(strategyConfig);
  const from = buildFromHeader({
    fromAddress: strategyConfig.fromAddress,
    fromName: strategyConfig.fromName,
  });
  // Every message carries a Message-ID we choose, so it can be a thread root
  // that later updates reference.
  const messageId = generateMessageId({
    fromAddress: strategyConfig.fromAddress,
    host: strategyConfig.host,
  });
  const reply =
    thread && thread.event !== "start"
      ? buildThreadHeaders({ rootMessageId: thread.root?.externalId })
      : undefined;
  try {
    const result = await transporter.sendMail({
      from,
      to: contact,
      subject: message.subject,
      text: message.text,
      html: message.html,
      messageId,
      ...reply,
    });
    return {
      ok: true,
      externalId: result.messageId ?? messageId,
      // A message that is not a reply (a start, or an update whose root is
      // gone or malformed) becomes the new thread root.
      ...(thread && !reply ? { threadRoot: { externalId: messageId } } : {}),
    };
  } catch (error) {
    return {
      ok: false,
      failure: smtpFailure({ error }),
      error: egressErrorText({ error, host: strategyConfig.host }),
    };
  }
}

/**
 * The SMTP strategy. `createTransportFor` is a test seam: production builds a
 * nodemailer transport; tests inject a stub so nothing touches the network.
 */
function createSmtpStrategy({
  createTransportFor = defaultTransportFactory,
}: {
  createTransportFor?: SmtpTransportFactory;
} = {}): NotificationStrategy<SmtpConfig, undefined, SmtpLayoutConfig, SmtpTeamAddress> {
  return {
    id: "smtp",
    label: "Email",
    description: "Get notifications by email",
    icon: "Mail",

    config: new Versioned({
      version: 3,
      schema: smtpConfigSchemaV3,
      migrations: migrationChain<z.infer<typeof smtpConfigSchemaV1>>()
        .step({
          fromVersion: 1,
          toVersion: 2,
          description:
            "Add trustCheckstackCertificates (enabled for existing configs)",
          // IDEMPOTENT: an explicit choice is kept; only a missing field is set.
          migrate: (data) => withTrustCheckstackCertificates(data),
        })
        .step({
          fromVersion: 2,
          toVersion: 3,
          description:
            "The username is a plain field: decrypt the stored value so the admin can read it back",
          // IDEMPOTENT: only ciphertext is decrypted; plain text stays as is.
          migrate: (data) => withDecryptedField({ data, key: "username" }),
        }),
    }),

    layoutConfig: new Versioned({
      version: 1,
      schema: smtpLayoutConfigSchemaV1,
    }),

    // Email bodies are sanitized HTML.
    messageFormat: htmlMessageFormat,

    // HTML digests, team mailboxes, In-Reply-To threading and an inline image.
    capabilities: { digest: true, team: true, threads: true, images: true },

    contactResolution: { type: "auth-email" },

    // A team channel: a shared mailbox or mailing list.
    team: {
      address: new Versioned({ version: 1, schema: smtpTeamAddressSchema }),
      describe: ({ address }) => address.email,
      toRecipient: ({ address }) => ({ contact: address.email, userConfig: undefined }),
      instructions:
        "Enter the address of the team's shared mailbox or mailing list.",
    },

  // Both are optional fields so that a half-filled form can be saved.
  isConfigured: ({ config }) => Boolean(config.host && config.fromAddress),

  adminInstructions: `
Checkstack sends email through your own mail server:

1. Enter your mail server's **address** and **port** (587 for most servers, 465 if it is secure from the first byte)
2. If authentication is required, provide **username** and **password**
3. Set the **sender email address** (must be valid for your mail server)
4. Optionally configure a **display name** for the sender

> **Tip**: For Gmail, use \`smtp.gmail.com\` port 587 with an App Password.

Updates of an incident or maintenance arrive as replies to the first email (same subject), so mail clients show them as one conversation. Digests arrive as a single email listing the held notifications.
`.trim(),

    async send({ contact, notification, strategyConfig, layoutConfig }) {
      return deliverMail({
        createTransportFor,
        strategyConfig,
        contact,
        message: buildEmailMessage({
          notification,
          layout: resolveLayout({ layoutConfig }),
        }),
        thread: notification.thread,
      });
    },

    async sendDigest(
      context: NotificationDigestSendContext<
        SmtpConfig,
        undefined,
        SmtpLayoutConfig
      >,
    ) {
      const { contact, digest, strategyConfig, layoutConfig } = context;
      return deliverMail({
        createTransportFor,
        strategyConfig,
        contact,
        message: buildDigestEmail({
          digest,
          layout: resolveLayout({ layoutConfig }),
        }),
        thread: undefined,
      });
    },
  };
}

const smtpStrategy = createSmtpStrategy();

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Plugin Definition
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    env.registerInit({
      deps: {},
      init: async () => {
        // Get the notification strategy extension point
        const extensionPoint = env.getExtensionPoint(
          notificationStrategyExtensionPoint,
        );

        // Register the SMTP strategy with our plugin metadata
        extensionPoint.register(smtpStrategy);
      },
    });
  },
});

export {
  smtpConfigSchemaV1,
  smtpConfigSchemaV2,
  smtpConfigSchemaV3,
  smtpLayoutConfigSchemaV1,
  createSmtpStrategy,
  smtpStrategy,
};
