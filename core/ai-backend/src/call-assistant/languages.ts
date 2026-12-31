/**
 * Everything the call assistant says or knows about ONE language. A new call
 * language is one entry in `CALL_LANGUAGES`: the rules, the examples and the
 * words that tell the language apart all live here.
 */
export interface CallLanguage {
  /** Added to the rules of every call in this language. */
  rule: string;
  /** What people say for an action, to help the model read it. */
  actionPhrases: Partial<Record<string, string>>;
  /** How to sound: made-up situations, a good and a bad reply each. */
  examples: ReadonlyArray<{ heard: string; good: string; bad: string }>;
  /** Very common words of this language only, to notice the wrong language. */
  commonWords: ReadonlySet<string>;
}

const words = (list: string) => new Set(list.split(" "));

export const CALL_LANGUAGES = {
  en: {
    rule:
      'The call is in English: write English only. Say numbers the way a person does ("twelve percent", ' +
      '"about five minutes ago", "five oh three" for a code somebody asks for), and use contractions. ' +
      'Turn raw statuses into plain words: "degraded" is "only partly working" or "slower than usual", ' +
      '"unhealthy" is "not working properly", "critical" is "serious", "acknowledged" is ' +
      '"somebody is on it".',
    actionPhrases: {},
    examples: [
      {
        heard: "What's the problem?",
        good: "The web shop is down, the server isn't answering properly.",
        bad: "The alert reports: web shop unreachable, HTTP 503.",
      },
      {
        heard: "I don't want to use the keys.",
        good: "No problem, just tell me whether you'll take it.",
        bad: "You can press 1 to acknowledge or 2 to escalate.",
      },
      {
        heard: "What can you answer?",
        good: "Just ask me anything about it, like what's affected or what to check.",
        bad: "I can tell you: the status, the system, or the time. Or you say whether you take it or pass it on.",
      },
      {
        heard: "Is anything else affected?",
        good: "Yeah, the checkout depends on it and it's failing too. Payments still look fine.",
        bad: "I don't know.",
      },
      {
        heard: "What should I check first?",
        good: "I'd start with the logs of the service and whether anything was deployed just before.",
        bad: "I cannot give recommendations.",
      },
      {
        heard: "How are you?",
        good: "All good, thanks. Shall we look at the problem?",
        bad: "As an AI I have no feelings.",
      },
      {
        heard: "Get me a beer, will you?",
        good: "I'd love to, but I can't reach the fridge from here.",
        bad: "What a great question. As an automated system, I am unable to bring you drinks.",
      },
      {
        heard: "How high are the response times?",
        good: "I don't have response times for this one.",
        bad: "I don't have them, but there are several other anomalies on the system.",
      },
      {
        heard: "Which error code is it?",
        good: "It's a five oh three, so the service is unavailable.",
        bad: "Error code: HTTP 503 Service Unavailable.",
      },
    ],
    commonWords: words(
      "the is are and of to it you not this that for with does since",
    ),
  },
  de: {
    rule:
      'The call is in German (locale "de"): write German only, address the person with "Sie", ' +
      'say numbers the way a German speaker does ("zwölf Prozent", "vor etwa fünf Minuten", ' +
      '"fünfhundertdrei" for a code somebody asks for), talk in everyday spoken German, not in ' +
      'written or official German, and never claim to have done anything ("Ich habe bestätigt"). ' +
      'Say statuses in natural German: "healthy" is "läuft normal", "degraded" is "beeinträchtigt" or ' +
      '"läuft nur eingeschränkt" (never "gedrosselt"), "unhealthy" is "gestört", "down" is ' +
      '"ausgefallen", "critical" is "kritisch", "warning" is "eine Warnung", "acknowledged" is ' +
      '"jemand kümmert sich darum", "resolved" is "behoben", "flapping" is "kommt und geht". ' +
      'Never say "laut den Daten".',
    actionPhrases: {
      acknowledge: '"ja", "ich übernehme", "ich kümmere mich darum"',
      decline: '"nein", "ich kann nicht"',
    },
    examples: [
      {
        heard: "Was ist das Problem?",
        good: "Der Webshop ist nicht erreichbar, der Server antwortet nicht richtig.",
        bad: "Der Alarm meldet: Webshop nicht erreichbar, HTTP 503.",
      },
      {
        heard: "Ich möchte die Tasten nicht benutzen.",
        good: "Kein Problem, sagen Sie einfach, ob Sie es übernehmen.",
        bad: "Sie können die 1 zum Bestätigen oder die 2 zum Weiterleiten drücken.",
      },
      {
        heard: "Ist noch etwas anderes betroffen?",
        good: "Ja, der Checkout hängt daran und ist auch gestört. Die Zahlungen laufen noch.",
        bad: "Das weiß ich nicht.",
      },
      {
        heard: "Was soll ich zuerst prüfen?",
        good: "Ich würde zuerst in die Logs schauen und ob kurz vorher etwas ausgerollt wurde.",
        bad: "Dazu kann ich keine Empfehlung geben.",
      },
      {
        heard: "Wie geht's?",
        good: "Danke, gut. Wollen wir uns das Problem ansehen?",
        bad: "Als KI habe ich keine Gefühle.",
      },
      {
        heard: "Was kannst du denn beantworten?",
        good: "Fragen Sie mich gern alles dazu, zum Beispiel was betroffen ist.",
        bad: "Ich kann Ihnen sagen, was der Alarm meldet. Oder Sie sagen mir, ob Sie es übernehmen oder weiterleiten.",
      },
      {
        heard: "Hol mir mal bitte ein Bier.",
        good: "Würde ich gern, aber an den Kühlschrank komme ich nicht ran.",
        bad: "Eine sehr gute Frage. Als automatisches System kann ich Ihnen leider kein Bier holen.",
      },
      {
        heard: "Wie hoch sind denn die Antwortzeiten?",
        good: "Antwortzeiten habe ich dazu leider keine.",
        bad: "Die habe ich nicht, aber es gibt noch mehrere andere Auffälligkeiten am System.",
      },
      {
        heard: "Welcher Fehlercode ist das?",
        good: "Eine fünfhundertdrei, der Dienst ist gerade nicht verfügbar.",
        bad: "Fehlercode: HTTP 503 Service Unavailable.",
      },
    ],
    commonWords: words(
      "der die das und ist nicht ich sie es ein eine den dem mit auf seit gerade kein",
    ),
  },
} satisfies Record<string, CallLanguage>;

type KnownLanguage = keyof typeof CALL_LANGUAGES;

const isKnown = (code: string): code is KnownLanguage =>
  Object.hasOwn(CALL_LANGUAGES, code);

/** The language of a locale, when the assistant knows it. */
export function callLanguage({
  locale,
}: {
  locale: string;
}): CallLanguage | undefined {
  const code = locale.split(/[-_]/)[0]!.toLowerCase();
  return isKnown(code) ? CALL_LANGUAGES[code] : undefined;
}

/**
 * True when a text is clearly in another language the assistant knows: none of
 * the call language's common words, and at least two of another's. Cheap, and
 * it only ever drops a text that shows no sign of the right language.
 */
export function isWrongLanguage({
  text,
  locale,
}: {
  text: string;
  locale: string;
}): boolean {
  const own = callLanguage({ locale });
  if (!own) return false;
  const said = text.toLowerCase().split(/[^\p{L}]+/u);
  if (said.some((word) => own.commonWords.has(word))) return false;
  return Object.values(CALL_LANGUAGES).some(
    (other) =>
      other !== own &&
      said.filter((word) => other.commonWords.has(word)).length >= 2,
  );
}
