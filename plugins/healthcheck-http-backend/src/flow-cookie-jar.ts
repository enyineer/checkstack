import { CookieJar } from "tough-cookie";

/**
 * The cookie jar of ONE flow run: RFC 6265 scoping (domain, path, Secure,
 * host-only, expiry) is tough-cookie's, never re-implemented here. A flow
 * builds a fresh jar per run, so nothing leaks between runs or checks.
 */
export class FlowCookieJar {
  private readonly jar = new CookieJar(undefined, {
    // A Set-Cookie for a public suffix (`Domain=com`) must never be accepted.
    rejectPublicSuffixes: true,
    looseMode: true,
  });

  /** Store every `Set-Cookie` of a response received from `url`. */
  store({ url, setCookies }: { url: string; setCookies: readonly string[] }): void {
    for (const cookie of setCookies) {
      try {
        this.jar.setCookieSync(cookie, url);
      } catch {
        // An invalid or out-of-scope cookie is dropped, as a browser would.
      }
    }
  }

  /** The `Cookie` header value to send to `url`, or `undefined` when none apply. */
  headerFor({ url }: { url: string }): string | undefined {
    const header = this.jar.getCookieStringSync(url);
    return header === "" ? undefined : header;
  }

  /** The value of a cookie in scope for `url`, or `undefined`. */
  valueOf({ url, name }: { url: string; name: string }): string | undefined {
    return this.jar.getCookiesSync(url).find((cookie) => cookie.key === name)?.value;
  }
}
