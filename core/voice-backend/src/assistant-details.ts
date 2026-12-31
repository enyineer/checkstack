import { redactCredentials } from "@checkstack/voice-backend-api";
import {
  AssistantDetailsSchema,
  clipText,
  MAX_DETAIL_DROPS,
  MAX_DETAIL_ERROR_CHARS,
  MAX_DETAIL_REQUESTS,
  MAX_DETAIL_TEXT_CHARS,
  MAX_DETAIL_TOOLS,
  type AssistantDetails,
} from "@checkstack/voice-common";

const clean = (text: string, max: number) =>
  clipText({ text: redactCredentials({ text }), max });

const optional = (text: string | undefined, max: number) =>
  text === undefined ? undefined : clean(text, max);

/**
 * What an engine reported, made safe to store: credentials removed (again, the
 * engine already did), every text and list cut to its limit. The engine may be
 * any plugin's, so nothing about its report is trusted. Undefined when it is
 * not a report at all.
 */
export function sanitizeDetails(
  details: AssistantDetails,
): AssistantDetails | undefined {
  const parsed = AssistantDetailsSchema.safeParse({
    ...details,
    connection: details.connection && {
      name: optional(details.connection.name, 200),
      model: optional(details.connection.model, 200),
    },
    requests: details.requests.slice(0, MAX_DETAIL_REQUESTS).map((request) => ({
      ...request,
      finishReason: optional(request.finishReason, 40),
      error: request.error && {
        ...request.error,
        message: clean(request.error.message, MAX_DETAIL_ERROR_CHARS),
      },
      text: optional(request.text, MAX_DETAIL_TEXT_CHARS),
      answer: optional(request.answer, MAX_DETAIL_TEXT_CHARS),
    })),
    tools: details.tools.slice(0, MAX_DETAIL_TOOLS).map((tool) => ({
      ...tool,
      name: clean(tool.name, 100),
      error: optional(tool.error, MAX_DETAIL_ERROR_CHARS),
    })),
    dropped: details.dropped.slice(0, MAX_DETAIL_DROPS).map((drop) => ({
      rule: clean(drop.rule, 100),
      match: optional(drop.match, 200),
    })),
    problem: details.problem && {
      ...details.problem,
      message: clean(details.problem.message, MAX_DETAIL_ERROR_CHARS),
    },
  });
  return parsed.success ? parsed.data : undefined;
}
