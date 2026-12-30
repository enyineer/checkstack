import {
  cardinalDe,
  digitWords,
  ordinalDe,
  yearWordsDe,
} from "./german-numbers";

/**
 * German text normalization before any engine speaks: dates, clock times,
 * numbers, units, abbreviations and the acronyms of IT alerts. The German
 * counterpart of `text-normalize.ts`; deterministic, so the result is part of
 * the audio cache key.
 */

const MONTHS = [
  "Januar",
  "Februar",
  "März",
  "April",
  "Mai",
  "Juni",
  "Juli",
  "August",
  "September",
  "Oktober",
  "November",
  "Dezember",
] as const;

/** Acronyms read letter by letter (the engine names the letters the German way). */
const SPELLED =
  /(?<![A-Za-zÄÖÜäöüß])(HTTPS|HTTP|DNS|TCP|UDP|TLS|SSL|SSH|API|URL|CPU|GPU|DB|VM|IP|VPN|SMTP|LDAP|SNMP|ICMP|NTP|SQL|CI|CD|SLA|SLO)(?![A-Za-zÄÖÜäöüß])/g;

const ABBREVIATIONS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bz\.\s?B\./g, "zum Beispiel"],
  [/\bd\.\s?h\./g, "das heißt"],
  [/\bu\.\s?a\./g, "unter anderem"],
  [/\bbzw\./g, ["beziehungs", "weise"].join("")],
  [/\bca\./g, "circa"],
  [/\busw\./g, "und so weiter"],
  [/\bevtl\./g, "eventuell"],
  [/\bggf\./g, "gegebenenfalls"],
  [/\bNr\./g, "Nummer"],
  [/\bStd\./g, "Stunden"],
  [/\bMin\./g, "Minuten"],
  [/\bSek\./g, "Sekunden"],
];

/** Units written after a number: [symbol, one, many]. */
const UNITS: ReadonlyArray<readonly [string, string, string]> = [
  ["ms", "Millisekunde", "Millisekunden"],
  ["µs", "Mikrosekunde", "Mikrosekunden"],
  ["s", "Sekunde", "Sekunden"],
  ["min", "Minute", "Minuten"],
  ["h", "Stunde", "Stunden"],
  ["KB", "Kilobyte", "Kilobyte"],
  ["MB", "Megabyte", "Megabyte"],
  ["GB", "Gigabyte", "Gigabyte"],
  ["TB", "Terabyte", "Terabyte"],
  ["GiB", "Gibibyte", "Gibibyte"],
  ["MiB", "Mebibyte", "Mebibyte"],
  ["MHz", "Megahertz", "Megahertz"],
  ["GHz", "Gigahertz", "Gigahertz"],
  ["°C", "Grad Celsius", "Grad Celsius"],
  ["%", "Prozent", "Prozent"],
  ["€", "Euro", "Euro"],
  ["req/s", "Anfrage pro Sekunde", "Anfragen pro Sekunde"],
];

const FEMININE = /(Millisekunde|Mikrosekunde|Sekunde|Minute|Stunde|Anfrage)/;

/** A word before an ordinal date that asks for the "-n" ending ("am", "seit dem", "bis zum"). */
const DATIVE = /(?:^|\s)(am|vom|zum|seit dem|ab dem|den|bis)\s$/i;

function dateWords({
  year,
  month,
  day,
  before,
}: {
  year: number | undefined;
  month: number;
  day: number;
  before: string;
}): string | undefined {
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  const ending = DATIVE.test(before) ? "n" : "r";
  const spoken = `${ordinalDe({ n: day })}${ending} ${MONTHS[month - 1]}`;
  return year === undefined
    ? spoken
    : `${spoken} ${yearWordsDe({ year })}`;
}

export function timeWordsDe({
  hour,
  minute,
}: {
  hour: number;
  minute: number;
}): string {
  const hours = hour === 1 ? "ein" : cardinalDe({ n: hour });
  return minute === 0
    ? `${hours} Uhr`
    : `${hours} Uhr ${cardinalDe({ n: minute })}`;
}

const ISO_DATE =
  /\b(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?(?![\d-])/g;
const DOTTED_DATE = /(?<![\d.])(\d{1,2})\.(\d{1,2})\.(\d{4})?(?![\d])/g;
const TIME =
  /(?<![\d:.])([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?(?![\d:])(\s?Uhr)?/g;
const PHONE = /(?<![\w.,:/$%+-])(\+?\(?\d[\d ()-]{5,}\d)(?![\w:/%])/g;
/** Version-like runs: three or more groups ("1.2.3", "10.0.0.1"). */
const DOTTED_RUN = /(?<![\w.])\d+(?:\.\d+){2,}(?![\w])/g;
const NUMBER =
  /(?<![\d.,])(\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?)(?![\d])/g;

const unitPattern = UNITS.map(([symbol]) =>
  symbol.replaceAll(/[$()*+.?[\\\]^{|}/]/g, String.raw`\$&`),
)
  .toSorted((a, b) => b.length - a.length)
  .join("|");
const WITH_UNIT = new RegExp(
  String.raw`(?<![\d.,A-Za-z])(\d+(?:[.,]\d+)?)\s?(${unitPattern})(?![A-Za-zÄÖÜäöü0-9])`,
  "g",
);

/** "12.500" -> 12500 written German style, "3.5" / "3,5" -> a decimal. */
export function numberWordsDe({ text }: { text: string }): string {
  const thousands = /^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(text);
  const plain = thousands ? text.replaceAll(".", "") : text;
  const [whole = "0", fraction] = plain.split(/[.,]/);
  const words =
    whole.length > 1 && whole.startsWith("0")
      ? digitWords({ digits: whole })
      : cardinalDe({ n: Number(whole) });
  return fraction === undefined
    ? words
    : `${words} Komma ${digitWords({ digits: fraction })}`;
}

function phoneWords({ match }: { match: string }): string | undefined {
  const digits = match.replaceAll(/\D/g, "");
  if (digits.length < 7 || digits.length > 15) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/.test(match.trim())) return undefined;
  if (!/[ ()-]/.test(match)) return undefined;
  const groups = match
    .replace(/^\+/, "")
    .split(/[\s()-]+/)
    .filter((group) => group !== "");
  return `${match.startsWith("+") ? "plus " : ""}${groups
    .map((group) => digitWords({ digits: group }))
    .join(", ")}`;
}

/** A host name ("jellyfin.home.arpa"): its dots are spoken. */
const HOST_NAME =
  /(?<![\w.-])[a-z][a-z0-9-]*(?:\.[a-z0-9][a-z0-9-]*)*\.[a-z]{2,}(?![\w-])/g;

/** Everything the platform normalizes before a German text is spoken. */
export function normalizeSpokenTextDe({
  text,
  keep = [],
}: {
  text: string;
  /** Words that are not spelled out, because someone said how they sound. */
  keep?: readonly string[];
}): string {
  let out = text.normalize("NFKC").replaceAll("&", " und ");
  for (const [pattern, words] of ABBREVIATIONS)
    out = out.replaceAll(pattern, words);
  out = out.replaceAll(
    ISO_DATE,
    (
      whole,
      year: string,
      month: string,
      day: string,
      hour: string | undefined,
      minute: string | undefined,
      offset: number,
      source: string,
    ) => {
      const date = dateWords({
        year: Number(year),
        month: Number(month),
        day: Number(day),
        before: source.slice(0, offset),
      });
      if (date === undefined) return whole;
      return hour === undefined || minute === undefined
        ? date
        : `${date}, um ${timeWordsDe({ hour: Number(hour), minute: Number(minute) })}`;
    },
  );
  out = out.replaceAll(
    DOTTED_DATE,
    (
      whole,
      day: string,
      month: string,
      year: string | undefined,
      offset: number,
      source: string,
    ) =>
      dateWords({
        year: year === undefined ? undefined : Number(year),
        month: Number(month),
        day: Number(day),
        before: source.slice(0, offset),
      }) ?? whole,
  );
  out = out.replaceAll(TIME, (_whole, hour: string, minute: string) =>
    timeWordsDe({ hour: Number(hour), minute: Number(minute) }),
  );
  out = out.replaceAll(
    PHONE,
    (whole: string) => phoneWords({ match: whole }) ?? whole,
  );
  out = out.replaceAll(DOTTED_RUN, (whole: string) =>
    whole
      .split(".")
      .map((part) => numberWordsDe({ text: part }))
      .join(" Punkt "),
  );
  out = out.replaceAll(
    WITH_UNIT,
    (_whole, amount: string, symbol: string) => {
      const [, one, many] = UNITS.find(([unit]) => unit === symbol)!;
      if (amount !== "1") return `${numberWordsDe({ text: amount })} ${many}`;
      return `${FEMININE.test(one) ? "eine" : "ein"} ${one}`;
    },
  );
  out = out.replaceAll(HOST_NAME, (host: string) =>
    host.replaceAll(".", " Punkt "),
  );
  const kept = new Set(keep.map((word) => word.toLowerCase()));
  out = out.replaceAll(SPELLED, (acronym: string) =>
    kept.has(acronym.toLowerCase()) ? acronym : [...acronym].join(" "),
  );
  // "db-1", "on-call", "eu_west": separate words.
  out = out
    .replaceAll(/(?<=[A-Za-zÄÖÜäöüß0-9])[-_](?=[A-Za-zÄÖÜäöüß])/g, " ")
    .replaceAll(/(?<=[A-Za-zÄÖÜäöüß])[-_](?=\d)/g, " ")
    .replaceAll(/\s{2,}/g, " ")
    .trim();
  out = out.replaceAll(NUMBER, (number: string) =>
    numberWordsDe({ text: number }),
  );
  return out;
}
