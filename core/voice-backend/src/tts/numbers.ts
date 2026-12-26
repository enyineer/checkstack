/** English number words for speech normalization. Pure; 0 to 999 999 999 999. */

const ONES = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
] as const;
const TENS = [
  "",
  "",
  "twenty",
  "thirty",
  "forty",
  "fifty",
  "sixty",
  "seventy",
  "eighty",
  "ninety",
] as const;
const ORDINAL_IRREGULAR: Record<string, string> = {
  one: "first",
  two: "second",
  three: "third",
  five: "fifth",
  eight: "eighth",
  nine: "ninth",
  twelve: "twelfth",
};

function below100({ n }: { n: number }): string {
  if (n < 20) return ONES[n]!;
  const ones = n % 10;
  return ones === 0
    ? TENS[Math.floor(n / 10)]!
    : `${TENS[Math.floor(n / 10)]}-${ONES[ones]}`;
}

function below1000({ n }: { n: number }): string {
  if (n < 100) return below100({ n });
  const rest = n % 100;
  return `${ONES[Math.floor(n / 100)]} hundred${rest === 0 ? "" : ` ${below100({ n: rest })}`}`;
}

/** 1204 -> "one thousand two hundred four". */
export function cardinal({ n }: { n: number }): string {
  if (!Number.isFinite(n) || n < 0 || n > 999_999_999_999) return String(n);
  if (n < 1000) return below1000({ n });
  const scales: Array<[number, string]> = [
    [1_000_000_000, "billion"],
    [1_000_000, "million"],
    [1000, "thousand"],
  ];
  const parts: string[] = [];
  let rest = n;
  for (const [size, name] of scales) {
    if (rest >= size) {
      parts.push(`${below1000({ n: Math.floor(rest / size) })} ${name}`);
      rest %= size;
    }
  }
  if (rest > 0) parts.push(below1000({ n: rest }));
  return parts.join(" ");
}

/** 18 -> "eighteenth". */
export function ordinal({ n }: { n: number }): string {
  const words = cardinal({ n });
  const cut = Math.max(words.lastIndexOf(" "), words.lastIndexOf("-")) + 1;
  const last = words.slice(cut);
  const converted =
    ORDINAL_IRREGULAR[last] ??
    (last.endsWith("y") ? `${last.slice(0, -1)}ieth` : `${last}th`);
  return `${words.slice(0, cut)}${converted}`;
}

/** 2026 -> "twenty twenty-six", 2005 -> "two thousand five", 1999 -> "nineteen ninety-nine". */
export function yearWords({ year }: { year: number }): string {
  if (year < 1000 || year > 2099) return cardinal({ n: year });
  if (year >= 2000 && year < 2010)
    return year === 2000 ? "two thousand" : `two thousand ${ONES[year - 2000]}`;
  const high = Math.floor(year / 100);
  const low = year % 100;
  return low === 0
    ? `${below100({ n: high })} hundred`
    : `${below100({ n: high })} ${low < 10 ? `oh ${ONES[low]}` : below100({ n: low })}`;
}

/** "0142" -> "zero one four two". */
export function digitWords({ digits }: { digits: string }): string {
  return [...digits].map((digit) => ONES[Number(digit)]).join(" ");
}

export const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;
