/**
 * Email layout utilities for notification strategies.
 *
 * Provides a responsive HTML email template that strategies can use
 * to wrap their content with consistent branding.
 *
 * @module
 */

/**
 * A notification subject as rendered by the email layout. Mirrors
 * `NotificationSubject` from `@checkstack/notification-common`.
 */
export interface EmailLayoutSubject {
  kind: string;
  id: string;
  name: string;
  url?: string;
  status?: "healthy" | "unhealthy" | "degraded" | "unknown";
}

/**
 * Options for the email layout wrapper.
 */
export interface EmailLayoutOptions {
  /** Email subject/title */
  title: string;
  /** Already-converted HTML body content */
  bodyHtml: string;
  /** Importance level affects the category badge color */
  importance: "info" | "warning" | "critical";
  /** Optional call-to-action button */
  action?: {
    label: string;
    url: string;
  };
  /**
   * Affected entities. Rendered as a card under the body, with each subject
   * as a clickable row when `url` is present. When `action` is omitted, the
   * subjects are the recipient's only navigation.
   */
  subjects?: EmailLayoutSubject[];
  /** Structured facts rendered as a name/value table under the body. */
  fields?: Array<{ name: string; value: string }>;
  /** Origin of the notification (e.g. "Incidents"), shown in the header meta line. */
  source?: string;
  /** When the event happened; shown in the header meta line (UTC). */
  timestamp?: Date;
  /** Optional http(s) image or chart URL shown under the body. */
  imageUrl?: string;

  // Admin-customizable options (via layoutConfig)
  /** Logo URL (max ~200px wide recommended). Rendered in the ink header. */
  logoUrl?: string;
  /**
   * Primary brand color (hex). Used for the CTA button. Defaults to Porcelain
   * ink (`EMAIL_COLORS.ink`): one filled ink button per message.
   */
  primaryColor?: string;
  /** Accent color (overrides primary for the CTA button if provided). */
  accentColor?: string;
  /** Footer text */
  footerText?: string;
  /** Footer links (e.g., Privacy Policy, Unsubscribe) */
  footerLinks?: Array<{ label: string; url: string }>;
}

/**
 * Porcelain colours for email chrome. Email clients cannot read CSS
 * variables, so these are the literal light-theme token values (mirroring
 * `porcelainTokens` in `@checkstack/ui`, which `backend-api` cannot import).
 * The header is ink, so its accents use the DARK-theme values, which are the
 * ones contrast-checked against an ink background.
 */
export const EMAIL_COLORS = {
  ground: "#F3F3EF",
  surface: "#FCFCFA",
  inset: "#ECECE6",
  ink: "#17191C",
  inkContrast: "#FCFCFA",
  muted: "#575C64",
  border: "#DCDCD4",
  link: "#24409E",
  upText: "#1B7050",
  degradedText: "#9A5A00",
  downText: "#C42A1C",
  /** Muted ink on the ink header (dark-theme muted). */
  headerMuted: "#9EA3AB",
  /** Header rule on ink (dark-theme border-strong). */
  headerBorder: "#464C53",
  headerDegraded: "#E6A73E",
  headerDown: "#FF6F61",
} as const;

/**
 * Importance badge in the header: an outlined label, never a filled pill.
 * `info` is neutral (Porcelain never colours info), warning reads as degraded
 * and critical as down.
 */
export const EMAIL_IMPORTANCE_BADGES = {
  info: { label: "Info", color: EMAIL_COLORS.headerMuted },
  warning: { label: "Warning", color: EMAIL_COLORS.headerDegraded },
  critical: { label: "Critical", color: EMAIL_COLORS.headerDown },
} as const;

/**
 * Subject status as the Porcelain glyph family (shape + word, never hue
 * alone). Unicode shapes render in every mail client, unlike inline SVG.
 */
export const EMAIL_SUBJECT_STATUS: Record<
  NonNullable<EmailLayoutSubject["status"]>,
  { glyph: string; word: string; color: string }
> = {
  healthy: { glyph: "&#9632;", word: "Up", color: EMAIL_COLORS.upText },
  degraded: {
    glyph: "&#9703;",
    word: "Degraded",
    color: EMAIL_COLORS.degradedText,
  },
  unhealthy: { glyph: "&#9670;", word: "Down", color: EMAIL_COLORS.downText },
  unknown: { glyph: "&#11034;", word: "No data", color: EMAIL_COLORS.muted },
};

// Public marketing site the footer wordmark links to.
const CHECKSTACK_URL = "https://checkstack.dev";

/**
 * HTML escaping for security.
 */
/**
 * Keep a URL only when it is a plain `http(s)` link (mail clients would happily
 * follow `javascript:` / `data:` hrefs produced from untrusted notification
 * text). Anything else is rendered as no link at all.
 */
function safeHref(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const { protocol } = new URL(url);
    return protocol === "http:" || protocol === "https:" ? url : undefined;
  } catch {
    return undefined;
  }
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

/**
 * Render the footer text, escaping it for safety and then linking any
 * "Checkstack" wordmark to the public site. The injected anchor is a trusted
 * constant and the rest of the text stays escaped, so this cannot introduce
 * markup from an admin-customized footer string.
 */
export function renderFooterText(text: string): string {
  return escapeHtml(text).replaceAll(
    "Checkstack",
    `<a href="${CHECKSTACK_URL}" style="color: inherit; text-decoration: underline;">Checkstack</a>`,
  );
}

/**
 * The Checkstack mark for the ink header: the mark inverted (a surface square
 * with an ink check) next to the wordmark, built from table cells so it
 * renders in every client (Gmail strips inline SVG and data-URI images).
 */
const HEADER_MARK_HTML = `<table role="presentation" cellpadding="0" cellspacing="0" style="margin-bottom: 16px;"><tr><td width="20" height="20" bgcolor="${EMAIL_COLORS.surface}" style="width: 20px; height: 20px; background-color: ${EMAIL_COLORS.surface}; color: ${EMAIL_COLORS.ink}; font-size: 14px; font-weight: 700; line-height: 20px; text-align: center;">&#10003;</td><td style="padding-left: 8px; color: ${EMAIL_COLORS.inkContrast}; font-size: 14px; font-weight: 700; line-height: 20px;">Checkstack</td></tr></table>`;

/**
 * Wrap HTML content in a Checkstack-branded responsive email template.
 *
 * Porcelain chrome: an ink header with the Checkstack mark (or the admin's
 * logo) and an outlined importance label, a flat surface card on the warm
 * ground background (1px border, no shadow, no grid pattern), cobalt links
 * and one ink call-to-action button.
 *
 * @example
 * ```typescript
 * const html = wrapInEmailLayout({
 *   title: "Password Reset",
 *   bodyHtml: "<p>Click the button below to reset your password.</p>",
 *   importance: "info",
 *   action: { label: "Reset Password", url: "https://..." },
 *   footerText: "Sent by Checkstack",
 * });
 * ```
 */
export function wrapInEmailLayout(options: EmailLayoutOptions): string {
  const {
    title,
    bodyHtml,
    importance,
    subjects,
    fields,
    source,
    timestamp,
    logoUrl,
    primaryColor,
    footerText = "This is an automated notification from Checkstack.",
    footerLinks = [],
  } = options;

  // Only http(s) links may become hrefs; a `javascript:` action is dropped.
  const action =
    options.action && safeHref(options.action.url) ? options.action : undefined;
  const imageUrl = safeHref(options.imageUrl);
  const metaLine = [
    source,
    timestamp
      ? `${timestamp.toISOString().slice(0, 16).replace("T", " ")} UTC`
      : undefined,
  ]
    .filter(Boolean)
    .join(" · ");

  const buttonColor = options.accentColor ?? primaryColor ?? EMAIL_COLORS.ink;
  const badge = EMAIL_IMPORTANCE_BADGES[importance];
  const C = EMAIL_COLORS;

  const fieldsHtml =
    fields && fields.length > 0
      ? `
              <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin-top: 20px; border-top: 1px solid ${C.border};">
                ${fields
                  .map(
                    (field) => `<tr>
                  <td style="padding: 8px 12px 8px 0; border-bottom: 1px solid ${C.border}; color: ${C.muted}; font-size: 13px; font-weight: 700; width: 35%; vertical-align: top;">${escapeHtml(field.name)}</td>
                  <td style="padding: 8px 0; border-bottom: 1px solid ${C.border}; color: ${C.ink}; font-size: 14px; vertical-align: top;">${escapeHtml(field.value)}</td>
                </tr>`,
                  )
                  .join("")}
              </table>
              `
      : "";

  const imageHtml = imageUrl
    ? `<img src="${escapeHtml(imageUrl)}" alt="" style="display: block; max-width: 100%; height: auto; margin-top: 20px; border: 1px solid ${C.border}; border-radius: 6px;">`
    : "";

  const subjectsHtml =
    subjects && subjects.length > 0
      ? `
              <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin-top: 20px; background-color: ${C.inset}; border: 1px solid ${C.border}; border-radius: 6px;">
                <tr>
                  <td style="padding: 12px 16px;">
                    <p style="margin: 0 0 8px 0; color: ${C.muted}; font-size: 12px; font-weight: 700;">
                      Affected
                    </p>
                    ${subjects
                      .map((subject) => {
                        const status = subject.status
                          ? EMAIL_SUBJECT_STATUS[subject.status]
                          : undefined;
                        const glyph = status
                          ? `<span aria-hidden="true" style="color:${status.color};font-size:12px;margin-right:8px;vertical-align:middle;">${status.glyph}</span>`
                          : "";
                        const word = status
                          ? `<span style="color:${status.color};font-size:12px;font-weight:500;margin-left:8px;vertical-align:middle;">${status.word}</span>`
                          : "";
                        const href = safeHref(subject.url);
                        const nameStyle = href
                          ? `color:${C.link};text-decoration:underline;`
                          : `color:${C.ink};`;
                        const name = href
                          ? `<a href="${escapeHtml(href)}" style="${nameStyle}font-size:14px;font-weight:500;vertical-align:middle;">${escapeHtml(subject.name)}</a>`
                          : `<span style="${nameStyle}font-size:14px;font-weight:500;vertical-align:middle;">${escapeHtml(subject.name)}</span>`;
                        return `<div style="padding:6px 0;border-bottom:1px solid ${C.border};">${glyph}${name}${word}</div>`;
                      })
                      .join("")}
                  </td>
                </tr>
              </table>
              `
      : "";

  const footerLinksHtml =
    footerLinks.length > 0
      ? footerLinks
          .map(
            (link) =>
              `<a href="${escapeHtml(link.url)}" style="color: ${C.muted}; text-decoration: underline;">${escapeHtml(link.label)}</a>`,
          )
          .join(" · ")
      : "";

  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <!-- Force light scheme so clients don't auto-invert the ink header -->
  <meta name="color-scheme" content="only light">
  <meta name="supported-color-schemes" content="light">
  <title>${escapeHtml(title)}</title>
  <!--[if mso]>
  <noscript>
    <xml>
      <o:OfficeDocumentSettings>
        <o:PixelsPerInch>96</o:PixelsPerInch>
      </o:OfficeDocumentSettings>
    </xml>
  </noscript>
  <![endif]-->
  <style>
    body, table, td, p, a, li, blockquote {
      -webkit-text-size-adjust: 100%;
      -ms-text-size-adjust: 100%;
    }
    table, td {
      mso-table-lspace: 0pt;
      mso-table-rspace: 0pt;
    }
    img {
      -ms-interpolation-mode: bicubic;
      border: 0;
      height: auto;
      line-height: 100%;
      outline: none;
      text-decoration: none;
    }
    body {
      margin: 0 !important;
      padding: 0 !important;
      width: 100% !important;
      font-family: 'Atkinson Hyperlegible Next', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
      background-color: ${C.ground};
    }
    .mono {
      font-family: 'Atkinson Hyperlegible Mono', ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, 'Liberation Mono', monospace;
    }
    a { color: ${C.link}; }
    /* Force-light-mode hardening: prevent Outlook/Apple Mail dark-mode auto-inversion. */
    [data-ogsc] .email-body, [data-ogsb] .email-body { color: ${C.ink} !important; background-color: ${C.surface} !important; }
    [data-ogsc] .email-card, [data-ogsb] .email-card { background-color: ${C.surface} !important; }
    [data-ogsc] .email-footer, [data-ogsb] .email-footer { background-color: ${C.surface} !important; }
    [data-ogsc] .button-label, [data-ogsb] .button-label { color: ${C.inkContrast} !important; }
  </style>
</head>
<body style="margin: 0; padding: 0; background-color: ${C.ground};">
  <span style="display:none !important; visibility:hidden; mso-hide:all; font-size:1px; color:${C.ground}; line-height:1px; max-height:0; max-width:0; opacity:0; overflow:hidden;">${escapeHtml(title)}</span>
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background-color: ${C.ground};">
    <tr>
      <td align="center" style="padding: 32px 16px;">
        <!-- Main container -->
        <table role="presentation" cellpadding="0" cellspacing="0" width="600" class="email-card" style="max-width: 600px; background-color: ${C.surface}; border: 1px solid ${C.border}; border-radius: 6px; overflow: hidden;">
          <!-- Header (flat ink, no pattern) -->
          <tr>
            <td bgcolor="${C.ink}" style="background-color: ${C.ink}; padding: 24px 28px 22px 28px; border-bottom: 1px solid ${C.headerBorder};">
              <table role="presentation" cellpadding="0" cellspacing="0" width="100%">
                <tr>
                  <td>
                    ${
                      logoUrl
                        ? `<img src="${escapeHtml(logoUrl)}" alt="Logo" style="max-width: 160px; height: auto; display: block; margin-bottom: 14px;">`
                        : HEADER_MARK_HTML
                    }
                    <table role="presentation" cellpadding="0" cellspacing="0" style="margin-bottom: 10px;">
                      <tr>
                        <td style="border: 1px solid ${badge.color}; color: ${badge.color}; padding: 2px 6px; border-radius: 4px; font-size: 12px; font-weight: 700;">
                          ${badge.label}
                        </td>
                      </tr>
                    </table>
                    <h1 style="margin: 0; color: ${C.inkContrast}; font-size: 20px; font-weight: 700; line-height: 1.3;">
                      ${escapeHtml(title)}
                    </h1>
                    ${
                      metaLine
                        ? `<p style="margin: 8px 0 0 0; color: ${C.headerMuted}; font-size: 12px; line-height: 1.4;">${escapeHtml(metaLine)}</p>`
                        : ""
                    }
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <!-- Body -->
          <tr>
            <td class="email-body" bgcolor="${C.surface}" style="padding: 28px 28px 24px 28px; background-color: ${C.surface}; color: ${C.ink};">
              <div style="color: ${C.ink}; font-size: 15px; line-height: 1.6;">
                ${bodyHtml}
              </div>
              ${fieldsHtml}
              ${imageHtml}
              ${subjectsHtml}
              ${
                action
                  ? `
              <!-- CTA button: bulletproof Outlook VML fallback + standard anchor for everyone else -->
              <table role="presentation" cellpadding="0" cellspacing="0" style="margin-top: 24px;">
                <tr>
                  <td bgcolor="${buttonColor}" style="background-color: ${buttonColor}; border-radius: 4px;">
                    <!--[if mso]>
                    <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${escapeHtml(action.url)}" style="height:44px;v-text-anchor:middle;width:220px;" arcsize="9%" stroke="f" fillcolor="${buttonColor}">
                      <w:anchorlock/>
                      <center style="color:${C.inkContrast};font-family:'Segoe UI',Arial,sans-serif;font-size:14px;font-weight:700;">${escapeHtml(action.label)}</center>
                    </v:roundrect>
                    <![endif]-->
                    <!--[if !mso]><!-- -->
                    <a href="${escapeHtml(action.url)}" class="button" style="display: inline-block; padding: 11px 20px; background-color: ${buttonColor}; border-radius: 4px; text-decoration: none; mso-hide: all;">
                      <span class="button-label" style="color: ${C.inkContrast}; font-family: 'Atkinson Hyperlegible Next', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; font-size: 14px; font-weight: 700; line-height: 1.5;">${escapeHtml(action.label)}</span>
                    </a>
                    <!--<![endif]-->
                  </td>
                </tr>
              </table>
              <p class="mono" style="margin: 16px 0 0 0; color: ${C.muted}; font-size: 12px; line-height: 1.5; word-break: break-all;">
                ${escapeHtml(action.url)}
              </p>
              `
                  : ""
              }
            </td>
          </tr>
          <!-- Footer -->
          <tr>
            <td class="email-footer" style="background-color: ${C.surface}; padding: 16px 28px; border-top: 1px solid ${C.border};">
              <p style="margin: 0; color: ${C.muted}; font-size: 12px; line-height: 1.5; text-align: center;">
                ${renderFooterText(footerText)}
              </p>
              ${
                footerLinksHtml
                  ? `
              <p style="margin: 8px 0 0 0; color: ${C.muted}; font-size: 12px; line-height: 1.5; text-align: center;">
                ${footerLinksHtml}
              </p>
              `
                  : ""
              }
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `.trim();
}
