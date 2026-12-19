declare module "misaki-js" {
  /** English grapheme-to-phoneme: `fromDir()("us")` resolves a function from text to phonemes. */
  export function fromDir(
    dir?: string,
  ): (variant: "us" | "gb") => Promise<(text: string) => string>;
}
