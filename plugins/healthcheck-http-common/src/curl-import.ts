/**
 * Turn a pasted `curl` command into a request step. Pure: a shell-style
 * tokenizer plus the option subset people copy out of browser dev tools and API
 * docs. Nothing is executed. Options that cannot be represented come back as
 * `warnings` so the editor can tell the user what was dropped.
 */
import type { HttpStepMethod, RequestStep } from "./flow-model";
import { HTTP_STEP_METHODS } from "./flow-model";

export type CurlParseResult =
  | { ok: true; step: RequestStep; warnings: string[] }
  | { ok: false; error: string };

/** Split a command line into words, honouring quotes and escapes (no expansion). */
export function tokenizeShell({
  command,
}: {
  command: string;
}): string[] | { error: string } {
  const tokens: string[] = [];
  let current = "";
  let inToken = false;
  let index = 0;
  const text = command.replaceAll(/\\\r?\n/g, " ");
  while (index < text.length) {
    const char = text[index] as string;
    if (char === "'") {
      const end = text.indexOf("'", index + 1);
      if (end === -1) return { error: "Unterminated single quote." };
      current += text.slice(index + 1, end);
      inToken = true;
      index = end + 1;
    } else if (char === "$" && text[index + 1] === "'") {
      // ANSI-C quoting: $'...' with backslash escapes.
      let cursor = index + 2;
      let out = "";
      let closed = false;
      while (cursor < text.length) {
        const c = text[cursor] as string;
        if (c === "'") {
          closed = true;
          break;
        }
        if (c === "\\" && cursor + 1 < text.length) {
          const next = text[cursor + 1] as string;
          const map: Record<string, string> = {
            n: "\n",
            r: "\r",
            t: "\t",
            "\\": "\\",
            "'": "'",
            '"': '"',
          };
          out += map[next] ?? next;
          cursor += 2;
          continue;
        }
        out += c;
        cursor += 1;
      }
      if (!closed) return { error: "Unterminated $'...' quote." };
      current += out;
      inToken = true;
      index = cursor + 1;
    } else if (char === '"') {
      let cursor = index + 1;
      let out = "";
      let closed = false;
      while (cursor < text.length) {
        const c = text[cursor] as string;
        if (c === '"') {
          closed = true;
          break;
        }
        if (c === "\\" && cursor + 1 < text.length) {
          const next = text[cursor + 1] as string;
          // Inside double quotes a backslash only escapes these characters.
          if (next === '"' || next === "\\" || next === "$" || next === "`") {
            out += next;
            cursor += 2;
            continue;
          }
        }
        out += c;
        cursor += 1;
      }
      if (!closed) return { error: "Unterminated double quote." };
      current += out;
      inToken = true;
      index = cursor + 1;
    } else if (char === "\\" && index + 1 < text.length) {
      current += text[index + 1] as string;
      inToken = true;
      index += 2;
    } else if (/\s/.test(char)) {
      if (inToken) {
        tokens.push(current);
        current = "";
        inToken = false;
      }
      index += 1;
    } else {
      current += char;
      inToken = true;
      index += 1;
    }
  }
  if (inToken) tokens.push(current);
  return tokens;
}

/** Long options that take a value, mapped to the canonical short/long name. */
const VALUE_OPTIONS: Record<string, string> = {
  "-X": "request",
  "--request": "request",
  "-H": "header",
  "--header": "header",
  "-d": "data",
  "--data": "data",
  "--data-raw": "data-raw",
  "--data-binary": "data-binary",
  "--data-ascii": "data",
  "--data-urlencode": "data-urlencode",
  "--json": "json",
  "-u": "user",
  "--user": "user",
  "-b": "cookie",
  "--cookie": "cookie",
  "-A": "user-agent",
  "--user-agent": "user-agent",
  "-e": "referer",
  "--referer": "referer",
  "--url": "url",
  "-F": "form",
  "--form": "form",
  "--form-string": "form",
  "-T": "upload",
  "--upload-file": "upload",
  "-m": "max-time",
  "--max-time": "max-time",
  "--connect-timeout": "ignored-value",
  "-o": "ignored-value",
  "--output": "ignored-value",
  "-w": "ignored-value",
  "--write-out": "ignored-value",
  "--proxy": "proxy",
  "-x": "proxy",
  "--cert": "cert",
  "-E": "cert",
  "--key": "cert",
  "--cacert": "cert",
  "--resolve": "ignored-value",
  "--retry": "ignored-value",
  "--max-redirs": "ignored-value",
  "--http-version": "ignored-value",
};

/** Flags that take no value, mapped to what they mean. */
const FLAG_OPTIONS: Record<string, string> = {
  "-k": "insecure",
  "--insecure": "insecure",
  "-I": "head",
  "--head": "head",
  "-G": "get",
  "--get": "get",
  "-L": "ignored",
  "--location": "ignored",
  "-s": "ignored",
  "--silent": "ignored",
  "-S": "ignored",
  "--show-error": "ignored",
  "-v": "ignored",
  "--verbose": "ignored",
  "-i": "ignored",
  "--include": "ignored",
  "-f": "ignored",
  "--fail": "ignored",
  "--compressed": "ignored",
  "-g": "ignored",
  "--globoff": "ignored",
  "--http1.1": "ignored",
  "--http2": "ignored",
  "-O": "ignored",
  "--remote-name": "ignored",
};

/** A parsed option occurrence. */
type OptionUse = { name: string; value?: string };

function splitShortCluster({
  token,
}: {
  token: string;
}): OptionUse[] | undefined {
  // `-sSL`, `-XPOST`, `-H'x: y'` (already unquoted by the tokenizer).
  const uses: OptionUse[] = [];
  let cursor = 1;
  while (cursor < token.length) {
    const key = `-${token[cursor]}`;
    if (key in FLAG_OPTIONS) {
      uses.push({ name: FLAG_OPTIONS[key] as string });
      cursor += 1;
      continue;
    }
    const valueName = VALUE_OPTIONS[key];
    if (valueName !== undefined) {
      const rest = token.slice(cursor + 1);
      uses.push(rest === "" ? { name: valueName } : { name: valueName, value: rest });
      return uses;
    }
    return undefined;
  }
  return uses;
}

function slugify({ text }: { text: string }): string {
  const slug = text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((part) => part !== "")
    .join("_")
    .slice(0, 32);
  return slug === "" ? "request" : slug;
}

function encodeUrlencodeData({ item }: { item: string }): string {
  // curl: `name=content` encodes the content; `=content` / `content` encodes all.
  const equals = item.indexOf("=");
  if (equals === -1) return encodeURIComponent(item);
  const name = item.slice(0, equals);
  const content = item.slice(equals + 1);
  return name === "" ? encodeURIComponent(content) : `${name}=${encodeURIComponent(content)}`;
}

function toBasicAuth({ credentials }: { credentials: string }): string {
  let binary = "";
  for (const byte of new TextEncoder().encode(credentials)) {
    binary += String.fromCodePoint(byte);
  }
  return `Basic ${btoa(binary)}`;
}

/**
 * Parse a `curl` command into a request step.
 *
 * Understands -X, -H, -d/--data*, --data-urlencode, --json, -u, -b, -A, -e,
 * -I, -G, --url and the usual no-op flags. `-k`, `-F`, `-T`, proxies and
 * certificates are reported as warnings (the check's own settings apply).
 */
export function parseCurl({
  command,
  id,
  name,
}: {
  command: string;
  /** Step id to use; derived from the method and path when omitted. */
  id?: string;
  /** Step name to use; derived from the method and path when omitted. */
  name?: string;
}): CurlParseResult {
  const tokens = tokenizeShell({ command: command.trim() });
  if (!Array.isArray(tokens)) return { ok: false, error: tokens.error };
  if (tokens.length === 0) return { ok: false, error: "The command is empty." };
  let cursor = 0;
  if (tokens[0] === "$") cursor = 1; // a pasted prompt
  if (tokens[cursor] !== "curl") {
    return { ok: false, error: 'The command must start with "curl".' };
  }
  cursor += 1;

  const warnings: string[] = [];
  const headers: Array<{ name: string; value: string }> = [];
  const dataParts: string[] = [];
  let urlencodeUsed = false;
  let explicitMethod: string | undefined;
  let url: string | undefined;
  let head = false;
  let useGet = false;
  let jsonData = false;
  let sawForm = false;

  const addHeader = ({ line }: { line: string }): void => {
    const colon = line.indexOf(":");
    if (colon === -1) {
      // `-H "X-Empty;"` style (send empty) is rare; drop with a warning.
      warnings.push(`Ignored header without a colon: ${line}`);
      return;
    }
    const headerName = line.slice(0, colon).trim();
    const value = line.slice(colon + 1).trim();
    if (headerName === "") return;
    if (value === "") {
      warnings.push(`Header "${headerName}" has no value and was dropped.`);
      return;
    }
    headers.push({ name: headerName, value });
  };

  const apply = ({ use }: { use: OptionUse }): "ok" | "needs-value" => {
    switch (use.name) {
      case "insecure": {
        warnings.push(
          "-k (skip certificate verification) is not imported. Add the certificate under Settings > Outbound network > Trusted certificates instead.",
        );
        return "ok";
      }
      case "head": {
        head = true;
        return "ok";
      }
      case "get": {
        useGet = true;
        return "ok";
      }
      case "ignored": {
        return "ok";
      }
    }
    if (use.value === undefined) return "needs-value";
    const value = use.value;
    switch (use.name) {
      case "request": {
        explicitMethod = value.toUpperCase();
        break;
      }
      case "header": {
        addHeader({ line: value });
        break;
      }
      case "data":
      case "data-raw":
      case "data-binary": {
        if (value.startsWith("@") && use.name !== "data-raw") {
          warnings.push(`Body from file ${value} cannot be imported. Paste the body instead.`);
        } else {
          dataParts.push(value);
        }
        break;
      }
      case "data-urlencode": {
        urlencodeUsed = true;
        dataParts.push(encodeUrlencodeData({ item: value }));
        break;
      }
      case "json": {
        jsonData = true;
        dataParts.push(value);
        break;
      }
      case "user": {
        if (value.includes(":")) {
          headers.push({ name: "Authorization", value: toBasicAuth({ credentials: value }) });
        } else {
          warnings.push("-u without a password is not imported (curl would prompt).");
        }
        break;
      }
      case "cookie": {
        if (value.includes("=")) {
          headers.push({ name: "Cookie", value });
        } else {
          warnings.push(`Cookie file ${value} cannot be imported.`);
        }
        break;
      }
      case "user-agent": {
        headers.push({ name: "User-Agent", value });
        break;
      }
      case "referer": {
        headers.push({ name: "Referer", value });
        break;
      }
      case "url": {
        url = value;
        break;
      }
      case "form": {
        sawForm = true;
        break;
      }
      case "upload": {
        warnings.push("-T (file upload) cannot be imported.");
        break;
      }
      case "proxy": {
        warnings.push(
          "A proxy option is not imported. Set the proxy in the check's HTTP settings.",
        );
        break;
      }
      case "cert": {
        warnings.push(
          "Certificate options are not imported. Set the client certificate in the check's HTTP settings.",
        );
        break;
      }
      case "max-time": {
        break;
      }
      default: {
        break;
      }
    }
    return "ok";
  };

  for (; cursor < tokens.length; cursor += 1) {
    const token = tokens[cursor] as string;
    if (token === "--") {
      for (cursor += 1; cursor < tokens.length; cursor += 1) {
        url ??= tokens[cursor] as string;
      }
      break;
    }
    if (token.startsWith("--")) {
      const equals = token.indexOf("=");
      const key = equals === -1 ? token : token.slice(0, equals);
      if (key in FLAG_OPTIONS) {
        apply({ use: { name: FLAG_OPTIONS[key] as string } });
        continue;
      }
      const valueName = VALUE_OPTIONS[key];
      if (valueName === undefined) {
        warnings.push(`Ignored unknown option ${key}.`);
        continue;
      }
      let value: string | undefined = equals === -1 ? undefined : token.slice(equals + 1);
      if (value === undefined) {
        cursor += 1;
        value = tokens[cursor];
        if (value === undefined) {
          return { ok: false, error: `Option ${key} needs a value.` };
        }
      }
      apply({ use: { name: valueName, value } });
      continue;
    }
    if (token.startsWith("-") && token.length > 1) {
      const uses = splitShortCluster({ token });
      if (uses === undefined) {
        warnings.push(`Ignored unknown option ${token}.`);
        continue;
      }
      for (const use of uses) {
        if (apply({ use }) === "needs-value") {
          cursor += 1;
          const value = tokens[cursor];
          if (value === undefined) {
            return { ok: false, error: `Option ${token} needs a value.` };
          }
          apply({ use: { name: use.name, value } });
        }
      }
      continue;
    }
    url ??= token;
  }

  if (url === undefined) return { ok: false, error: "No URL found in the command." };
  if (sawForm) {
    warnings.push("Form uploads (-F) are not imported. Paste the encoded body instead.");
  }
  // curl accepts a bare host; the check needs a scheme.
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = `http://${url}`;

  let body: string | undefined;
  if (dataParts.length > 0) {
    body = dataParts.join(jsonData ? "" : "&");
  }
  if (jsonData) {
    if (!headers.some((header) => header.name.toLowerCase() === "content-type")) {
      headers.push({ name: "Content-Type", value: "application/json" });
    }
    if (!headers.some((header) => header.name.toLowerCase() === "accept")) {
      headers.push({ name: "Accept", value: "application/json" });
    }
  } else if (
    body !== undefined &&
    urlencodeUsed === false &&
    !headers.some((header) => header.name.toLowerCase() === "content-type")
  ) {
    // curl's default for -d.
    headers.push({ name: "Content-Type", value: "application/x-www-form-urlencoded" });
  }

  if (useGet && body !== undefined) {
    url = `${url}${url.includes("?") ? "&" : "?"}${body}`;
    body = undefined;
    // -G with -d turns the data into the query: drop the body headers.
    const index = headers.findIndex(
      (header) => header.name.toLowerCase() === "content-type",
    );
    if (index !== -1) headers.splice(index, 1);
  }

  const defaultMethod = body === undefined ? "GET" : "POST";
  const method: string = head ? "HEAD" : (explicitMethod ?? defaultMethod);
  if (!(HTTP_STEP_METHODS as readonly string[]).includes(method)) {
    return { ok: false, error: `Method ${method} is not supported.` };
  }

  let path = "request";
  try {
    const parsed = new URL(url);
    path = parsed.pathname === "/" ? parsed.hostname : parsed.pathname;
  } catch {
    // keep the default; the URL is validated when the step is saved
  }
  const derived = `${method.toLowerCase()}_${slugify({ text: path })}`.slice(0, 32);

  const step: RequestStep = {
    type: "request",
    id: id ?? derived,
    name: name ?? `${method} ${path}`.slice(0, 100),
    method: method as HttpStepMethod,
    url,
    ...(headers.length > 0 ? { headers } : {}),
    ...(body === undefined ? {} : { body }),
  };
  return { ok: true, step, warnings };
}
