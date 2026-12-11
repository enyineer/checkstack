/**
 * The public origin people's browsers and outside services reach Checkstack
 * at: OAuth return pages, the channel sign-in callback and the client metadata
 * URL registered with a provider. It is `BASE_URL`, the one variable every
 * deployment sets (`.env.example`, Docker, Helm). `VITE_API_BASE_URL` is a
 * frontend build variable a backend pod usually does not have, so reading it
 * sent providers to `http://localhost:3000` in production.
 */
export function publicBaseUrl({
  env,
}: {
  env: Readonly<Record<string, string | undefined>>;
}): string {
  const configured = env.BASE_URL?.trim();
  return stripTrailingSlashes({
    value: configured && configured.length > 0 ? configured : "http://localhost:3000",
  });
}

function stripTrailingSlashes({ value }: { value: string }): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === "/") end--;
  return value.slice(0, end);
}
