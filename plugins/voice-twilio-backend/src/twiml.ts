import { recognitionHints } from "@checkstack/voice-backend-api";
import {
  isCompiledListenNode,
  normalizeSpeech,
  type CallCommand,
  type CompiledCallFlow,
} from "@checkstack/voice-common";

/** XML 1.0 forbids control characters other than tab, newline and carriage return. */
function withoutControlCharacters({ text }: { text: string }): string {
  let out = "";
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 0x20 && code !== 0x09 && code !== 0x0A && code !== 0x0D)
      continue;
    out += char;
  }
  return out;
}

/** Escape text for an XML text node or attribute. Control characters are dropped. */
export function escapeXml({ text }: { text: string }): string {
  return withoutControlCharacters({ text })
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

const LANGUAGES: Record<string, string> = {
  en: "en-US",
  de: "de-DE",
  fr: "fr-FR",
  es: "es-ES",
  it: "it-IT",
  nl: "nl-NL",
  pt: "pt-BR",
};

/** Voices that speak the language well (Amazon Polly through Twilio). */
const DEFAULT_VOICES: Record<string, string> = {
  "en-US": "Polly.Joanna",
  "de-DE": "Polly.Vicki",
  "fr-FR": "Polly.Lea",
  "es-ES": "Polly.Lucia",
  "it-IT": "Polly.Bianca",
  "nl-NL": "Polly.Laura",
  "pt-BR": "Polly.Camila",
};

/** The BCP 47 tag Twilio wants for a platform locale (`en` -> `en-US`). */
export function twilioLanguage({ locale }: { locale: string }): string {
  if (/^[a-z]{2}-[A-Za-z]{2}$/.test(locale)) return locale;
  return LANGUAGES[locale.toLowerCase().split("-")[0] ?? ""] ?? "en-US";
}

export interface RenderTwimlArgs {
  commands: CallCommand[];
  flow: CompiledCallFlow;
  /** The address of the next webhook turn; `stepId` is appended for waiting steps. */
  actionUrl: (args: { stepId: string }) => string;
  voice?: string;
  /** What the call said so far: its names are recognition hints. */
  spoken?: readonly string[];
  /** The first document of an answered call: it starts with a short pause. */
  pickedUp?: boolean;
  /** Whether the caller may speak over a question. */
  bargeIn?: boolean;
}

/**
 * Silence after the pick-up, so the first words are not spoken into a phone
 * that is still opening its audio. Before any `<Gather>`, so a "hello" said
 * meanwhile is not taken as the answer to the first question. `<Pause>` takes
 * whole seconds only and cannot wait for a greeting to end.
 */
const PICK_UP_PAUSE = '<Pause length="1"/>';

/** Nothing for an empty text: a follow-up question only listens. */
function sayTag({
  text,
  language,
  voice,
}: {
  text: string;
  language: string;
  voice: string | undefined;
}): string {
  if (text.trim() === "") return "";
  const chosen = voice ?? DEFAULT_VOICES[language];
  const voiceAttribute = chosen
    ? ` voice="${escapeXml({ text: chosen })}"`
    : "";
  return `<Say${voiceAttribute} language="${language}">${escapeXml({ text })}</Say>`;
}

/**
 * A prompt that says one of the step's phrases ("say acknowledge") must not be
 * spoken over: its echo on a speakerphone would be taken as that answer.
 */
function saysAPhrase({
  prompt,
  phrases,
}: {
  prompt: string;
  phrases: readonly string[];
}): boolean {
  const said = ` ${normalizeSpeech({ text: prompt })} `;
  return phrases.some((phrase) =>
    said.includes(` ${normalizeSpeech({ text: phrase })} `),
  );
}

/** Twilio `hints`: comma separated phrases, at most 500 characters. */
export function speechHints({ phrases }: { phrases: string[] }): string {
  const kept: string[] = [];
  let length = 0;
  for (const phrase of new Set(
    phrases.map((entry) => entry.trim()).filter(Boolean),
  )) {
    const cleaned = phrase.replaceAll(",", " ");
    if (length + cleaned.length + 2 > 500) break;
    kept.push(cleaned);
    length += cleaned.length + 2;
  }
  return kept.join(", ");
}

/**
 * Translate the interpreter's commands into one TwiML document. A command list
 * ends at the first thing that waits for the caller (`gather`/`listen`) or at
 * the end of the call, so the document is exactly one turn.
 *
 * - `say` -> `<Say>`; `pause` -> `<Pause>`; `hangup` -> `<Hangup/>`
 * - `gather` -> `<Gather input="dtmf" numDigits="1">`
 * - `listen` -> `<Gather input="speech dtmf">` with the phrase hints of the step
 * - `finishOnKey=""`: by default Twilio swallows "#" as the end-of-input key, but
 *   a flow may offer it as an answer.
 * - `outcome` produces nothing: the platform derives it from the events.
 *
 * A `<Gather>` that hears nothing falls through to a `<Redirect>` back to the
 * same turn with `timeout=1`, which is how a silent caller is reported.
 */
export function renderTwiml({
  commands,
  flow,
  actionUrl,
  voice,
  spoken,
  pickedUp = false,
  bargeIn = true,
}: RenderTwimlArgs): string {
  const language = twilioLanguage({ locale: flow.locale });
  const body: string[] = pickedUp ? [PICK_UP_PAUSE] : [];
  for (const command of commands) {
    switch (command.type) {
      case "say": {
        body.push(sayTag({ text: command.text, language, voice }));
        break;
      }
      case "pause": {
        body.push(`<Pause length="${command.seconds}"/>`);
        break;
      }
      case "hangup": {
        body.push("<Hangup/>");
        break;
      }
      case "outcome": {
        break;
      }
      case "gather": {
        const action = escapeXml({
          text: actionUrl({ stepId: command.stepId }),
        });
        body.push(
          `<Gather input="dtmf" numDigits="1" finishOnKey="" timeout="${command.timeoutSeconds}" action="${action}" method="POST">${sayTag({ text: command.prompt, language, voice })}</Gather>`,
          `<Redirect method="POST">${escapeXml({ text: `${actionUrl({ stepId: command.stepId })}&timeout=1` })}</Redirect>`,
        );
        break;
      }
      case "listen": {
        const action = escapeXml({
          text: actionUrl({ stepId: command.stepId }),
        });
        const step = flow.nodes.find(
          (candidate) => candidate.id === command.stepId,
        );
        const phrases = isCompiledListenNode(step)
          ? step.speech.flatMap((intent) => intent.phrases)
          : [];
        const hints = speechHints({
          phrases: recognitionHints({ phrases, spoken }),
        });
        const hintAttribute = hints
          ? ` hints="${escapeXml({ text: hints })}"`
          : "";
        body.push(
          `<Gather input="speech dtmf"${bargeIn && !saysAPhrase({ prompt: command.prompt, phrases }) ? "" : ' bargeIn="false"'} numDigits="1" finishOnKey="" timeout="${command.timeoutSeconds}" speechTimeout="auto" language="${language}"${hintAttribute} action="${action}" method="POST">${sayTag({ text: command.prompt, language, voice })}</Gather>`,
          `<Redirect method="POST">${escapeXml({ text: `${actionUrl({ stepId: command.stepId })}&timeout=1` })}</Redirect>`,
        );
        break;
      }
    }
  }
  return `<?xml version="1.0" encoding="UTF-8"?><Response>${body.join("")}</Response>`;
}

/** The document for a turn that has nothing more to say: end the call. */
export function hangupTwiml(): string {
  return '<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>';
}

/**
 * The document that fills the wait for a spoken answer: a short phrase when one
 * is due, then one round of the thinking sound (a key pressed during either
 * answers the step), then the next request asks whether the answer is there.
 * Twilio plays a document to its end before the next, so a phrase is never cut
 * off by the answer. Without a sound the wait is a second of silence.
 */
export function thinkingTwiml({
  soundUrl,
  keyUrl,
  waitUrl,
  phrase,
}: {
  soundUrl?: string;
  keyUrl: string;
  waitUrl: string;
  phrase?: { text: string; locale: string; voice?: string };
}): string {
  const said = phrase
    ? sayTag({
        text: phrase.text,
        language: twilioLanguage({ locale: phrase.locale }),
        voice: phrase.voice,
      })
    : "";
  const sound = soundUrl ? `<Play>${escapeXml({ text: soundUrl })}</Play>` : "";
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Gather input="dtmf" numDigits="1" finishOnKey="" timeout="1" action="${escapeXml({ text: keyUrl })}" method="POST">${said}${sound}</Gather><Redirect method="POST">${escapeXml({ text: waitUrl })}</Redirect></Response>`;
}

/** The one-sentence document of a test call. */
export function sayOnceTwiml({
  text,
  language,
  voice,
}: {
  text: string;
  language: string;
  voice?: string;
}): string {
  return `<?xml version="1.0" encoding="UTF-8"?><Response>${PICK_UP_PAUSE}${sayTag({ text, language, voice })}<Hangup/></Response>`;
}
