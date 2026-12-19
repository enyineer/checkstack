/**
 * The request body of a step: which kind it is, whether JSON is valid (a
 * `${{ ... }}` reference may stand where a JSON value goes), and pretty
 * printing. Only `body` and the `Content-Type` header are stored; the kind is
 * derived. See `body.logic.test.ts`.
 */
import { extractErrorMessage } from "@checkstack/common";
import { findReferences, type RequestStep } from "@checkstack/healthcheck-http-common";

export type BodyKind = "none" | "json" | "text";

type Header = NonNullable<RequestStep["headers"]>[number];

const HEADER = (name: string) => (header: Header) =>
  header.name.toLowerCase() === name;

/** The value of a header, by case-insensitive name. */
export function headerValue({
  headers,
  name,
}: {
  headers: RequestStep["headers"];
  name: string;
}): string | undefined {
  return headers?.find(HEADER(name.toLowerCase()))?.value;
}

/** `{"a":1}` or `[1]`: starts like a JSON document. */
function looksLikeJson({ text }: { text: string }): boolean {
  return /^\s*[[{]/.test(text);
}

/** The body kind a step has now: JSON by its content type or by its look, text otherwise. */
export function bodyKindOf({ step }: { step: RequestStep }): BodyKind {
  const body = step.body;
  if (body === undefined || body === "") {
    return /json/i.test(headerValue({ headers: step.headers, name: "content-type" }) ?? "")
      ? "json"
      : "none";
  }
  const contentType = headerValue({ headers: step.headers, name: "content-type" });
  if (contentType !== undefined) return /json/i.test(contentType) ? "json" : "text";
  return looksLikeJson({ text: body }) ? "json" : "text";
}

/** A JSON text with each `${{ ... }}` replaced by `null`, so a reference may stand for a value. */
function withReferencesAsNull({ text }: { text: string }): string {
  let out = text;
  for (const reference of findReferences({ text })) {
    out = out.replace(reference.raw, "null");
  }
  return out;
}

/**
 * Why a JSON body is not valid JSON, or `undefined` when it is (or is empty).
 * A reference inside a string is fine; a reference in a value position counts
 * as a value.
 */
export function jsonProblem({ text }: { text: string }): string | undefined {
  if (text.trim() === "") return undefined;
  try {
    JSON.parse(text);
    return undefined;
  } catch {
    try {
      JSON.parse(withReferencesAsNull({ text }));
      return undefined;
    } catch (error) {
      return extractErrorMessage(error);
    }
  }
}

/** The body pretty printed, or `undefined` when it is not valid JSON on its own. */
export function formatJson({ text }: { text: string }): string | undefined {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return undefined;
  }
}

/** Set (or add) a header, keeping the others and the case of an existing name. */
export function withHeader({
  headers,
  name,
  value,
}: {
  headers: RequestStep["headers"];
  name: string;
  value: string;
}): NonNullable<RequestStep["headers"]> {
  const list = [...(headers ?? [])];
  const index = list.findIndex(HEADER(name.toLowerCase()));
  if (index === -1) return [...list, { name, value }];
  list[index] = { ...(list[index] as Header), value };
  return list;
}

/** Switching the body kind: JSON adds the content type when there is none; None drops the body. */
export function changeBodyKind({
  step,
  kind,
}: {
  step: RequestStep;
  kind: BodyKind;
}): RequestStep {
  if (kind === "none") {
    const { body: _body, ...rest } = step;
    return rest;
  }
  if (kind === "json") {
    const has = headerValue({ headers: step.headers, name: "content-type" }) !== undefined;
    return {
      ...step,
      ...(has
        ? {}
        : {
            headers: withHeader({
              headers: step.headers,
              name: "Content-Type",
              value: "application/json",
            }),
          }),
    };
  }
  return step;
}

/** The step with this body text; an empty text removes the body. */
export function withBody({
  step,
  body,
}: {
  step: RequestStep;
  body: string;
}): RequestStep {
  if (body !== "") return { ...step, body };
  const { body: _body, ...rest } = step;
  return rest;
}
