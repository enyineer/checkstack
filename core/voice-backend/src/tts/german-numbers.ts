/** German number words for speech normalization. Pure; 0 to 999 999 999 999. */

const ONES = [
  "null",
  "eins",
  "zwei",
  "drei",
  "vier",
  "fünf",
  "sechs",
  "sieben",
  "acht",
  "neun",
  "zehn",
  "elf",
  "zwölf",
  "dreizehn",
  "vierzehn",
  "fünfzehn",
  "sechzehn",
  "siebzehn",
  "achtzehn",
  "neunzehn",
] as const;
const TENS = [
  "",
  "",
  "zwanzig",
  "dreißig",
  "vierzig",
  "fünfzig",
  "sechzig",
  "siebzig",
  "achtzig",
  "neunzig",
] as const;

/** "ein" in front of "und", "hundert" and "tausend". */
const combining = ({ n }: { n: number }) => (n === 1 ? "ein" : ONES[n]!);

function below100({ n }: { n: number }): string {
  if (n < 20) return ONES[n]!;
  const ones = n % 10;
  const tens = TENS[Math.floor(n / 10)]!;
  return ones === 0 ? tens : `${combining({ n: ones })}und${tens}`;
}

function below1000({ n }: { n: number }): string {
  if (n < 100) return below100({ n });
  const rest = n % 100;
  return `${combining({ n: Math.floor(n / 100) })}hundert${rest === 0 ? "" : below100({ n: rest })}`;
}

/** 1204 -> "eintausendzweihundertvier". */
export function cardinalDe({ n }: { n: number }): string {
  if (!Number.isFinite(n) || n < 0 || n > 999_999_999_999) return String(n);
  if (n < 1000) return below1000({ n });
  const parts: string[] = [];
  let rest = n;
  for (const [size, one, many] of [
    [1_000_000_000, "eine Milliarde", "Milliarden"],
    [1_000_000, "eine Million", "Millionen"],
  ] as const) {
    if (rest >= size) {
      const count = Math.floor(rest / size);
      parts.push(count === 1 ? one : `${below1000({ n: count })} ${many}`);
      rest %= size;
    }
  }
  let low = "";
  if (rest >= 1000) {
    const count = Math.floor(rest / 1000);
    low = `${count === 1 ? "ein" : below1000({ n: count }).replace(/eins$/, "ein")}tausend`;
    rest %= 1000;
  }
  if (rest > 0) low += below1000({ n: rest });
  if (low !== "") parts.push(low);
  return parts.join(" ");
}

/** The stem of an ordinal ("achtzehnte"); the caller adds the ending. */
export function ordinalDe({ n }: { n: number }): string {
  const irregular: Record<number, string> = {
    1: "erste",
    3: "dritte",
    7: "siebte",
    8: "achte",
  };
  const known = irregular[n];
  if (known) return known;
  return `${cardinalDe({ n })}${n < 20 ? "te" : "ste"}`;
}

/** 2026 -> "zweitausendsechsundzwanzig", 1999 -> "neunzehnhundertneunundneunzig". */
export function yearWordsDe({ year }: { year: number }): string {
  if (year >= 1100 && year < 2000) {
    const low = year % 100;
    return `${below100({ n: Math.floor(year / 100) })}hundert${low === 0 ? "" : below100({ n: low })}`;
  }
  return cardinalDe({ n: year }).replace(/^eintausend/, "tausend");
}

/** "0142" -> "null eins vier zwei". */
export function digitWords({ digits }: { digits: string }): string {
  return [...digits].map((digit) => ONES[Number(digit)]).join(" ");
}
