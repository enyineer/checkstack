import {
  createBackendPlugin,
  type NotificationDeliveryResult,
  type NotificationDigestSendContext,
  type NotificationSendContext,
  type NotificationStrategy,
  Versioned,
  configString,
  configNumber,
  configBoolean,
  secret,
} from "@checkstack/backend-api";
import {
  notificationStrategyExtensionPoint,
} from "@checkstack/notification-backend";
import { z } from "zod";
import { createTransport, type Transporter } from "nodemailer";
import { pluginMetadata } from "./plugin-metadata";
import { DEFAULT_PRIMARY_COLOR, resolvePrimaryColor } from "./layout-colors";
import {
  buildDigestEmail,
  buildEmailMessage,
  buildFromHeader,
  buildThreadHeaders,
  generateMessageId,
} from "./message";
import { extractErrorMessage, defineForm, field } from "@checkstack/common";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SMTP Configuration Schema
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * SMTP configuration schema with versioning support.
 * Uses configString with x-secret for sensitive fields.
 */
const smtpConfigSchemaV1 = defineForm(
  z.object({
    host: field.ui(configString({}).max(253).optional(), {
      label: "Server host",
      description: "SMTP server hostname",
      placeholder: "smtp.example.com",
      section: "connection",
    }),
    port: field.ui(configNumber({}).int().min(1).max(65_535).default(587), {
      label: "Port",
      description: "SMTP server port. Usually 587 (STARTTLS) or 465 (TLS).",
      section: "connection",
    }),
    secure: field.ui(configBoolean({}).default(false), {
      label: "Use TLS from the start",
      description: "Use TLS/SSL (port 465)",
      help: {
        summary: "Turn on for port 465. Leave off for port 587, which upgrades to TLS after connecting.",
      },
      section: "connection",
    }),
    username: field.ui(secret().max(512).optional(), {
      label: "Username",
      description: "SMTP username",
      help: { summary: "Leave empty when your server accepts mail without signing in." },
      section: "auth",
    }),
    password: field.ui(secret().max(4096).optional(), {
      label: "Password",
      description: "SMTP password",
      section: "auth",
    }),
    fromAddress: field.ui(configString({}).email().max(320).optional(), {
      label: "From address",
      description: "Sender email address",
      placeholder: "checkstack@example.com",
      section: "sender",
    }),
    fromName: field.ui(configString({}).max(256).optional(), {
      label: "From name",
      description: "Sender display name",
      placeholder: "Checkstack",
      section: "sender",
    }),
  }),
  {
    sections: [
      { id: "connection", title: "Connection", description: "The mail server Checkstack sends through." },
      {
        id: "auth",
        title: "Authentication",
        description: "The account Checkstack signs in with, if your server requires one.",
      },
      { id: "sender", title: "Sender", description: "How the sender shows up in your users' inboxes." },
    ],
  },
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

type SmtpConfig = z.infer<typeof smtpConfigSchemaV1>;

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
      description: "Logo URL (max 200px wide)",
      placeholder: "https://example.com/logo.png",
      section: "branding",
    }),
    primaryColor: field.ui(
      configString({ "x-color": true }).max(64).default(DEFAULT_PRIMARY_COLOR),
      {
        label: "Button color",
        description: "Button color (hex). Defaults to ink; links are always cobalt.",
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
        description: "Footer text",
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

type SmtpTransportFactory = (config: SmtpConfig) => SmtpTransportLike;

const defaultTransportFactory: SmtpTransportFactory = (config) =>
  createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    auth: config.username
      ? {
          user: config.username,
          pass: config.password,
        }
      : undefined,
  }) as Transporter as SmtpTransportLike;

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
      success: false,
      error: "SMTP is not configured. Please configure host and fromAddress.",
    };
  }
  const transporter = createTransportFor(strategyConfig);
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
      success: true,
      externalId: result.messageId ?? messageId,
      // A message that is not a reply (a start, or an update whose root is
      // gone or malformed) becomes the new thread root.
      ...(thread && !reply ? { threadRoot: { externalId: messageId } } : {}),
    };
  } catch (error) {
    return {
      success: false,
      error: extractErrorMessage(error),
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
    label: "Email (SMTP)",
    description: "Send notifications via email using SMTP",
    icon: "Mail",

    config: new Versioned({
      version: 1,
      schema: smtpConfigSchemaV1,
    }),

    layoutConfig: new Versioned({
      version: 1,
      schema: smtpLayoutConfigSchemaV1,
    }),

    contactResolution: { type: "auth-email" },

    // A team channel: a shared mailbox or mailing list.
    team: {
      address: new Versioned({ version: 1, schema: smtpTeamAddressSchema }),
      describe: ({ address }) => address.email,
      toRecipient: ({ address }) => ({ contact: address.email, userConfig: undefined }),
      instructions:
        "Enter the team's shared mailbox or mailing list address. The verification code is emailed there.",
    },

  adminInstructions: `
## SMTP Configuration

Configure your SMTP server to enable email notifications:

1. Enter your SMTP server **hostname** and **port** (587 for TLS, 465 for SSL)
2. If authentication is required, provide **username** and **password**
3. Set the **sender email address** (must be valid for your mail server)
4. Optionally configure a **display name** for the sender

> **Tip**: For Gmail, use \`smtp.gmail.com\` port 587 with an App Password.

Every message gets its own \`Message-ID\`. Updates of an incident or maintenance are sent with \`In-Reply-To\` and \`References\` pointing at the first message (same subject), so mail clients show them as one conversation. Digests arrive as a single email listing the held notifications.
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
  smtpLayoutConfigSchemaV1,
  createSmtpStrategy,
  smtpStrategy,
};
