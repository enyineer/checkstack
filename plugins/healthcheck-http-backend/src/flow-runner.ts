import {
  createPatternRunner,
  evaluateAssertionSet,
  normalizeAssertionSet,
  queryJsonPath,
  extractErrorMessage,
} from "@checkstack/common";
import {
  compileStepRules,
  FLOW_RESPONSES_FIELD,
  isSensitiveByDefault,
  splitReferences,
  stepResultKey,
  type FlowExtract,
  type FlowStep,
  type RequestStep,
} from "@checkstack/healthcheck-http-common";
import {
  isSensitiveHeaderName,
  MASKED_HEADER_VALUE,
} from "@checkstack/healthcheck-common";
import type { CollectorFailure } from "@checkstack/healthcheck-backend-api";
import { TransportStageError } from "@checkstack/backend-api";
import { maskSecretsDeep } from "@checkstack/secrets-common";
import { renderTemplatePreview, type TemplateContext } from "@checkstack/template-engine";
import type { HttpResponse, HttpTransportClient } from "./transport-client";
import { FlowCookieJar } from "./flow-cookie-jar";
import { describeFlowField } from "./flow-labels";
import { ruleStateKey, type FlowRuleStates } from "./flow-rule-states";
import { secretForms } from "./secret-forms";

/** Redirect hops one step follows (each hop is a separate, guarded request). */
export const MAX_FLOW_REDIRECTS = 10;

/** Most of a step's response body kept for assertions, in characters. */
const ASSERTION_BODY_CAP_CHARS = 512 * 1024;

/** The trace stays under this size (JSON characters) so it survives capture. */
const TRACE_BUDGET_CHARS = 56_000;

/** Why a flow stopped (the `failureClass` metric). */
export type FlowFailureClass =
  | "assertion"
  | "extract"
  | "transport"
  | "timeout"
  | "config";

/** What people read for each {@link FlowFailureClass}. */
export const FLOW_FAILURE_CLASS_LABELS: Record<FlowFailureClass, string> = {
  assertion: "A rule failed",
  extract: "A value could not be read from the response",
  transport: "Could not connect",
  timeout: "No answer in time",
  config: "A setting is wrong",
};

/** A step's outcome as shown in the trace. */
export type FlowStepStatus = "passed" | "failed" | "skipped";

interface HopRecord {
  status: number;
  url: string;
}

interface StepRecord {
  step: RequestStep;
  status: FlowStepStatus;
  failure?: string;
  delayMs?: number;
  request?: {
    method: string;
    url: string;
    headers: Record<string, string>;
    body?: string;
  };
  response?: {
    statusCode: number;
    statusText: string;
    headers: Record<string, string>;
    body: string;
    bodyBytes: number;
    redirects: HopRecord[];
  };
  responseTimeMs?: number;
  extracted: Array<{ variable: string; value: string; sensitive: boolean }>;
}

/** What {@link runFlow} hands back. */
export interface FlowRunOutput {
  success: boolean;
  stepsPassed: number;
  stepsTotal: number;
  totalMs: number;
  failedStep?: string;
  failureClass?: FlowFailureClass;
  /** One sentence on why the flow stopped (masked). */
  failureReason?: string;
  /** Masked, size-capped per-step trace (JSON text) for the run viewer. */
  trace: string;
  /** Masked per-step responses (JSON text) that step assertions read. */
  responses: string;
  /** How each step rule ended on the UNMASKED responses (JSON text, no values). */
  ruleStates: string;
  /** Flattened per-step metrics: `steps.<id>.statusCode` and friends. */
  flat: Record<string, number | boolean>;
  /** Set only when the probe could not complete (a transport or config failure). */
  error?: CollectorFailure;
}

/** A failure that stops the flow: becomes `failedStep` + `failureClass`. */
class FlowStop extends Error {
  constructor(
    readonly failureClass: FlowFailureClass,
    message: string,
  ) {
    super(message);
    this.name = "FlowStop";
  }
}

/** Substitute `${{ ... }}` and render `{{ environment.* }}` in one field. */
function renderField({
  text,
  encode,
  variables,
  envValues,
  context,
}: {
  text: string;
  /** Encoder for substituted values (URLs encode; headers and bodies do not). */
  encode: (value: string) => string;
  variables: ReadonlyMap<string, string>;
  envValues: Readonly<Record<string, string>>;
  context: TemplateContext;
}): string {
  let out = "";
  for (const segment of splitReferences({ text })) {
    if (segment.kind === "literal") {
      // Only literal runs go through the template engine, so a substituted
      // value can never be re-interpreted as a template.
      out += renderTemplatePreview({ value: segment.text, context });
      continue;
    }
    const { reference } = segment;
    const value =
      reference.kind === "step"
        ? variables.get(`${reference.stepId}.${reference.variable}`)
        : envValues[reference.name];
    if (value === undefined) {
      throw new FlowStop(
        "config",
        reference.kind === "step"
          ? `${reference.raw} has no value: step "${reference.stepId}" did not extract "${reference.variable}".`
          : `${reference.raw} has no value: "${reference.name}" is not in the flow's secrets.`,
      );
    }
    out += encode(value);
  }
  return out;
}

/** Method and body of the request that follows a redirect (fetch semantics). */
export function nextHopRequest({
  method,
  body,
  status,
}: {
  method: string;
  body: string | undefined;
  status: number;
}): { method: string; body: string | undefined; dropBodyHeaders: boolean } {
  const toGet =
    (status === 303 && method !== "GET" && method !== "HEAD") ||
    ((status === 301 || status === 302) && method === "POST");
  if (toGet) return { method: "GET", body: undefined, dropBodyHeaders: true };
  return { method, body, dropBodyHeaders: false };
}

const BODY_HEADERS = new Set(["content-type", "content-length", "content-encoding"]);

/** Headers a redirect to ANOTHER origin must never carry. */
const CREDENTIAL_HEADERS = new Set(["authorization", "proxy-authorization", "cookie"]);

function isRedirectStatus(status: number): boolean {
  return [301, 302, 303, 307, 308].includes(status);
}

function setHeader({
  headers,
  name,
  value,
}: {
  headers: Record<string, string>;
  name: string;
  value: string;
}): void {
  for (const existing of Object.keys(headers)) {
    if (existing.toLowerCase() === name.toLowerCase()) delete headers[existing];
  }
  headers[name] = value;
}

function removeHeaders({
  headers,
  names,
}: {
  headers: Record<string, string>;
  names: ReadonlySet<string>;
}): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers).filter(([name]) => !names.has(name.toLowerCase())),
  );
}

function valueToText({ value }: { value: unknown }): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

/** Read one extract from a finished response, or explain why it cannot be. */
function runExtract({
  extract,
  response,
  json,
  bodyText,
  jar,
  url,
}: {
  extract: FlowExtract;
  response: HttpResponse;
  json: unknown;
  bodyText: string;
  jar: FlowCookieJar;
  url: string;
}): { value: string } | { problem: string } {
  switch (extract.from) {
    case "jsonPath": {
      if (json === undefined) return { problem: "the response body is not JSON" };
      let matches;
      try {
        matches = queryJsonPath({ path: extract.expression, json });
      } catch (error) {
        return { problem: `invalid JSONPath: ${extractErrorMessage(error)}` };
      }
      const text = valueToText({ value: matches[0]?.value });
      if (text === undefined) {
        return { problem: `JSONPath ${extract.expression} matched nothing` };
      }
      return text === "" ? { problem: `JSONPath ${extract.expression} matched an empty value` } : { value: text };
    }
    case "header": {
      const value = response.headers[extract.expression.toLowerCase()];
      return value === undefined || value === ""
        ? { problem: `the response has no ${extract.expression} header` }
        : { value };
    }
    case "cookie": {
      const value = jar.valueOf({ url, name: extract.expression });
      return value === undefined || value === ""
        ? { problem: `no cookie named ${extract.expression} is set` }
        : { value };
    }
    case "regex": {
      const { match, problem } = createPatternRunner().exec({
        pattern: extract.expression,
        text: bodyText,
      });
      if (problem !== undefined) return { problem: `the regular expression cannot run: ${problem}` };
      if (!match) return { problem: `the pattern /${extract.expression}/ did not match the body` };
      const value = match[1] ?? match[0] ?? "";
      return value === "" ? { problem: "the pattern matched an empty value" } : { value };
    }
  }
}

function maskedHeaders({ headers }: { headers: Record<string, string> }): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers).map(([name, value]) => [
      name,
      isSensitiveHeaderName(name) ? MASKED_HEADER_VALUE : value,
    ]),
  );
}

function cut({ text, limit }: { text: string; limit: number }): string {
  return text.length <= limit ? text : `${text.slice(0, limit)}... [${text.length - limit} more characters]`;
}

/** Strip userinfo from a URL for the trace. */
function traceUrl({ url }: { url: string }): string {
  try {
    const parsed = new URL(url);
    parsed.username = "";
    parsed.password = "";
    return parsed.toString();
  } catch {
    return url;
  }
}

/** The masked, size-capped trace of a run (one JSON text). */
export function buildTrace({
  records,
  maskValues,
}: {
  records: readonly StepRecord[];
  maskValues: ReadonlySet<string>;
}): string {
  const render = ({ bodyCap }: { bodyCap: number }): string => {
    const steps = records.map((record) => ({
      id: record.step.id,
      name: record.step.name,
      status: record.status,
      ...(record.failure === undefined ? {} : { failure: record.failure }),
      ...(record.delayMs ? { delayMs: record.delayMs } : {}),
      ...(record.request
        ? {
            request: {
              method: record.request.method,
              url: traceUrl({ url: record.request.url }),
              headers: maskedHeaders({ headers: record.request.headers }),
              ...(record.request.body === undefined
                ? {}
                : { body: cut({ text: record.request.body, limit: bodyCap }) }),
            },
          }
        : {}),
      ...(record.response
        ? {
            response: {
              statusCode: record.response.statusCode,
              statusText: record.response.statusText,
              headers: maskedHeaders({ headers: record.response.headers }),
              body: cut({ text: record.response.body, limit: bodyCap }),
              bodyBytes: record.response.bodyBytes,
              ...(record.response.redirects.length > 0
                ? {
                    redirects: record.response.redirects.map((hop) => ({
                      status: hop.status,
                      url: traceUrl({ url: hop.url }),
                    })),
                  }
                : {}),
            },
          }
        : {}),
      ...(record.responseTimeMs === undefined ? {} : { responseTimeMs: record.responseTimeMs }),
      ...(record.extracted.length > 0
        ? {
            extracted: Object.fromEntries(
              record.extracted.map((entry) => [
                entry.variable,
                entry.sensitive ? MASKED_HEADER_VALUE : cut({ text: entry.value, limit: 512 }),
              ]),
            ),
          }
        : {}),
    }));
    const masked = maskSecretsDeep({ value: { version: 1, steps }, values: maskValues });
    return JSON.stringify(masked);
  };
  let text = "";
  for (const bodyCap of [8192, 4096, 2048, 1024, 512, 256, 128, 0]) {
    text = render({ bodyCap });
    if (text.length <= TRACE_BUDGET_CHARS) return text;
  }
  return text;
}

/**
 * Run a flow: the steps in order through the strategy's GUARDED exec (SSRF
 * deny ranges, proxy, trusted CAs, egress rules apply to every request and
 * every redirect hop), a per-run cookie jar, variables extracted from earlier
 * responses, per-step assertions graded as each step finishes, and ONE
 * timeout budget for the whole flow.
 *
 * A step that fails an unhealthy assertion or an extract stops the flow (later
 * steps are `skipped`, `failedStep` names the step) but is NOT a transport
 * error. Only a request that cannot complete, or a config problem that
 * prevents sending one, sets `error`; earlier steps' results are kept.
 */
export async function runFlow({
  steps,
  client,
  timeoutMs,
  envValues = {},
  context = { environment: {}, check: {}, system: {} },
  registerSecretValue,
  signal,
  now = () => performance.now(),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}: {
  steps: ReadonlyArray<FlowStep>;
  client: HttpTransportClient;
  /** The flow's total budget, shared by every delay, request and redirect hop. */
  timeoutMs: number;
  /** The flow's resolved secrets, read as `${{ env.NAME }}`. */
  envValues?: Readonly<Record<string, string>>;
  context?: TemplateContext;
  /** Hand extracted sensitive values to the run's secret masker. */
  registerSecretValue?: (value: string) => void;
  signal?: AbortSignal;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}): Promise<FlowRunOutput> {
  const startedAt = now();
  const deadline = startedAt + timeoutMs;
  const jar = new FlowCookieJar();
  const variables = new Map<string, string>();
  const maskValues = new Set<string>();
  // The run's masker already knows the plain secrets, but not the forms this
  // runner turns them into.
  const hide = (value: string): void => {
    for (const form of secretForms({ value })) {
      maskValues.add(form);
      registerSecretValue?.(form);
    }
  };
  for (const value of Object.values(envValues)) hide(value);
  const ruleStates: FlowRuleStates = {};
  const records: StepRecord[] = steps.map((step) => ({
    step: step as RequestStep,
    status: "skipped",
    extracted: [],
  }));
  const flat: Record<string, number | boolean> = {};
  const responses: Record<
    string,
    { body: string; json?: unknown; headers: Record<string, string> }
  > = {};
  let failedStep: string | undefined;
  let failureClass: FlowFailureClass | undefined;
  let error: CollectorFailure | undefined;
  let flowOrigin: string | undefined;
  let stepsPassed = 0;
  let stopped = false;

  for (const [index, flowStep] of steps.entries()) {
    const step = flowStep as RequestStep;
    const record = records[index] as StepRecord;
    if (stopped) {
      flat[stepResultKey({ stepId: step.id, field: "skipped" })] = true;
      continue;
    }
    flat[stepResultKey({ stepId: step.id, field: "skipped" })] = false;
    record.status = "failed";
    try {
      if (signal?.aborted) {
        throw new FlowStop("timeout", "The run was aborted before this step.");
      }
      const delayMs = step.delayBeforeMs ?? 0;
      if (delayMs > 0) {
        if (delayMs >= deadline - now()) {
          throw new FlowStop("timeout", "The flow's time budget ran out while waiting before this step.");
        }
        record.delayMs = delayMs;
        await sleep(delayMs);
      }

      const encodeUrl = (value: string): string => encodeURIComponent(value);
      const keep = (value: string): string => value;
      const render = ({ text, encode }: { text: string; encode: (value: string) => string }) =>
        renderField({ text, encode, variables, envValues, context });

      let url = render({ text: step.url, encode: encodeUrl });
      let method: string = step.method;
      let body = step.body === undefined ? undefined : render({ text: step.body, encode: keep });
      let headers: Record<string, string> = {};
      for (const header of step.headers ?? []) {
        const value = render({ text: header.value, encode: keep });
        if (/[\r\n]/.test(value)) {
          throw new FlowStop(
            "config",
            `Header "${header.name}" would contain a line break after substitution.`,
          );
        }
        setHeader({ headers, name: header.name, value });
      }

      let parsed: URL;
      try {
        parsed = new URL(url);
      } catch {
        throw new FlowStop("config", `The URL "${url}" is not valid after substitution.`);
      }
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new FlowStop("config", `Only http and https URLs are allowed, got ${parsed.protocol}`);
      }
      flowOrigin ??= parsed.origin;

      record.request = { method, url, headers: { ...headers }, ...(body === undefined ? {} : { body }) };

      const stepStart = now();
      const redirects: HopRecord[] = [];
      let response: HttpResponse | undefined;
      for (let hop = 0; hop <= MAX_FLOW_REDIRECTS; hop += 1) {
        const remaining = deadline - now();
        if (remaining <= 0) {
          throw new FlowStop("timeout", "The flow's time budget ran out during this step.");
        }
        const hopUrl = new URL(url);
        // Cookies are chosen per hop by the jar's RFC 6265 scoping.
        const userCookie = Object.entries(headers).find(
          ([name]) => name.toLowerCase() === "cookie",
        )?.[1];
        const jarCookie = jar.headerFor({ url });
        const requestHeaders = { ...headers };
        const cookie = [userCookie, jarCookie].filter(Boolean).join("; ");
        if (cookie !== "") setHeader({ headers: requestHeaders, name: "Cookie", value: cookie });

        response = await client.exec({
          url,
          method: method as HttpTransportClientMethod,
          headers: requestHeaders,
          ...(body === undefined ? {} : { body }),
          timeout: Math.max(100, Math.min(step.timeout ?? remaining, remaining)),
          redirect: "manual",
          // The strategy's own credentials go to the flow's origin only.
          strategyAuth: hopUrl.origin === flowOrigin,
        });
        jar.store({ url, setCookies: response.setCookies ?? [] });

        const location = response.headers["location"];
        if (!isRedirectStatus(response.statusCode) || !location) break;
        if (hop === MAX_FLOW_REDIRECTS) {
          throw new FlowStop("transport", `Too many redirects (more than ${MAX_FLOW_REDIRECTS}).`);
        }
        redirects.push({ status: response.statusCode, url });
        let next: URL;
        try {
          next = new URL(location, url);
        } catch {
          throw new FlowStop("transport", `The redirect target "${location}" is not a valid URL.`);
        }
        if (next.protocol !== "http:" && next.protocol !== "https:") {
          throw new FlowStop("transport", `The redirect leaves http and https (${next.protocol}).`);
        }
        const rewritten = nextHopRequest({ method, body, status: response.statusCode });
        method = rewritten.method;
        body = rewritten.body;
        if (rewritten.dropBodyHeaders) headers = removeHeaders({ headers, names: BODY_HEADERS });
        // A different origin must not receive the user's credentials (the
        // strategy's own are dropped by `strategyAuth` above).
        if (next.origin !== hopUrl.origin) {
          headers = removeHeaders({ headers, names: CREDENTIAL_HEADERS });
        }
        url = next.toString();
      }
      if (!response) throw new FlowStop("transport", "No response was received.");

      const responseTimeMs = Math.round(now() - stepStart);
      const bodyText = response.body;
      let json: unknown;
      if (!response.bodyTruncated && bodyText.trim() !== "") {
        try {
          json = JSON.parse(bodyText);
        } catch {
          json = undefined;
        }
      }
      record.response = {
        statusCode: response.statusCode,
        statusText: response.statusText,
        headers: response.headers,
        body: bodyText,
        bodyBytes: response.bodyBytes ?? bodyText.length,
        redirects,
      };
      record.responseTimeMs = responseTimeMs;
      flat[stepResultKey({ stepId: step.id, field: "statusCode" })] = response.statusCode;
      flat[stepResultKey({ stepId: step.id, field: "responseTimeMs" })] = responseTimeMs;
      flat[stepResultKey({ stepId: step.id, field: "ok" })] =
        response.statusCode >= 200 && response.statusCode < 400;
      flat[stepResultKey({ stepId: step.id, field: "bodyLength" })] =
        response.bodyBytes ?? bodyText.length;
      // A body rule then reads only the start of the body: say so.
      const bodyRuleOnCutBody =
        (response.bodyTruncated === true ||
          bodyText.length > ASSERTION_BODY_CAP_CHARS) &&
        (step.assertions ?? []).some((rule) => rule.field === "body");
      if (bodyRuleOnCutBody) {
        flat[stepResultKey({ stepId: step.id, field: "bodyTruncated" })] = true;
      }
      responses[step.id] = {
        body: bodyText.slice(0, ASSERTION_BODY_CAP_CHARS),
        ...(json === undefined ? {} : { json }),
        headers: response.headers,
      };

      // Extract first: a later step may need the value even if an assertion
      // of this step failed, but a missing value stops the flow.
      for (const extract of step.extract ?? []) {
        const outcome = runExtract({ extract, response, json, bodyText, jar, url });
        if ("problem" in outcome) {
          throw new FlowStop(
            "extract",
            `Could not extract "${extract.variable}": ${outcome.problem}.`,
          );
        }
        const sensitive = extract.sensitive ??
          isSensitiveByDefault({ from: extract.from, variable: extract.variable });
        variables.set(`${step.id}.${extract.variable}`, outcome.value);
        record.extracted.push({ variable: extract.variable, value: outcome.value, sensitive });
        if (sensitive) hide(outcome.value);
      }

      // Grade this step on the values as received. The responses leave this
      // runner masked, so the states travel with them: "stop here" and the
      // stored verdict always agree.
      const stepRules = compileStepRules({ step });
      const graded = evaluateAssertionSet({
        set: normalizeAssertionSet(stepRules),
        result: { ...flat, [FLOW_RESPONSES_FIELD]: JSON.stringify(responses) },
        describeField: (field) => describeFlowField({ field, withStep: false }),
      });
      for (const [index, outcome] of graded.rules.entries()) {
        const rule = stepRules[index];
        if (rule) ruleStates[ruleStateKey({ rule })] = outcome.state;
      }
      const verdict = graded.verdict;
      if (verdict === "unhealthy") {
        throw new FlowStop(
          "assertion",
          `${graded.summary ?? "a rule failed"}${
            bodyRuleOnCutBody
              ? " (the body is too large, only its start was checked)"
              : ""
          }`,
        );
      }
      record.status = verdict === "healthy" ? "passed" : "failed";
      if (verdict === "healthy") stepsPassed += 1;
    } catch (error_) {
      stopped = true;
      failedStep = step.id;
      if (error_ instanceof FlowStop) {
        failureClass = error_.failureClass;
        record.failure = error_.message;
        if (error_.failureClass === "config" || error_.failureClass === "timeout") {
          error = {
            message: `Step "${step.id}": ${error_.message}`,
            kind: error_.failureClass,
            retryable: false,
          };
        } else if (error_.failureClass === "transport") {
          error = {
            message: `Step "${step.id}": ${error_.message}`,
            kind: "unreachable",
            retryable: true,
          };
        }
      } else {
        const message = extractErrorMessage(error_);
        const timedOut = /timed out|timeout/i.test(message);
        failureClass = timedOut ? "timeout" : "transport";
        record.failure = message;
        error = {
          message: `Step "${step.id}": ${message}`,
          kind: timedOut ? "timeout" : "unreachable",
          ...(error_ instanceof TransportStageError ? { stage: error_.stage } : {}),
          retryable: true,
        };
      }
      // A step whose request never produced a response is not "ok".
      if (record.response === undefined) {
        flat[stepResultKey({ stepId: step.id, field: "ok" })] = false;
      }
      // A stopped step's assertion verdict (extract/assertion) leaves its
      // response metrics in place for the rules to grade.
    }
  }

  const totalMs = Math.round(now() - startedAt);
  const maskedResponses = maskSecretsDeep({ value: responses, values: maskValues });
  const maskText = (text: string): string =>
    maskSecretsDeep({ value: text, values: maskValues }) as string;
  if (error) error = { ...error, message: maskText(error.message) };
  for (const record of records) {
    if (record.failure !== undefined) record.failure = maskText(record.failure);
  }
  const failed = records.find((record) => record.step.id === failedStep);
  const failureReason =
    failed?.failure === undefined ? undefined : `Step "${failed.step.name}": ${failed.failure}`;
  return {
    success: failedStep === undefined,
    stepsPassed,
    stepsTotal: steps.length,
    totalMs,
    ...(failedStep === undefined ? {} : { failedStep }),
    ...(failureClass === undefined ? {} : { failureClass }),
    ...(failureReason === undefined ? {} : { failureReason }),
    trace: buildTrace({ records, maskValues }),
    responses: JSON.stringify(maskedResponses),
    ruleStates: JSON.stringify(ruleStates),
    flat,
    ...(error ? { error } : {}),
  };
}

type HttpTransportClientMethod = Parameters<HttpTransportClient["exec"]>[0]["method"];
