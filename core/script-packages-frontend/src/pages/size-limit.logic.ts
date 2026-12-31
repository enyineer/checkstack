/** Why the two sizes cannot be saved, or `undefined`. */
export function sizeLimitProblem({
  warnMb,
  blockMb,
}: {
  warnMb: number | null;
  blockMb: number | null;
}): string | undefined {
  if (warnMb === null || blockMb === null) return "Enter both sizes";
  return warnMb >= blockMb ? "The warning has to come before the limit" : undefined;
}
