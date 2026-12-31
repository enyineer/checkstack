import {
  LineCounter,
  parseAllDocuments,
  isMap,
  isNode,
  isScalar,
  type Document,
} from "yaml";
import { entityEnvelopeSchema } from "@checkstack/gitops-common";
import type { z } from "zod";
import { extractErrorMessage } from "@checkstack/common";
import type { EntityEnvelope } from "@checkstack/gitops-common";

/**
 * A successfully parsed entity with its content hash for diffing.
 */
export interface ParsedEntity {
  /** The validated entity envelope. */
  entity: EntityEnvelope;
  /** SHA-256 hex hash of the raw YAML source for this entity. */
  contentHash: string;
}

/**
 * An error encountered during parsing or validation.
 */
export interface ParseError {
  /** 0-based document index within the YAML file. */
  documentIndex: number;
  /** Human-readable error message. */
  message: string;
}

/**
 * Result of parsing a YAML file containing one or more entity documents.
 */
export interface ParseResult {
  entities: ParsedEntity[];
  errors: ParseError[];
}

/**
 * One document of a YAML text, parsed and checked against the entity envelope,
 * with the detail a validator needs (zod issues, line numbers). The sync uses
 * the same function through {@link parseEntityDocuments}, so a validator and a
 * real sync can never disagree about what is a valid document.
 */
export interface ParsedDocument {
  /** 0-based position of the document in the text. */
  documentIndex: number;
  /** 1-based line the document starts on. */
  line: number;
  /** YAML-level syntax errors (the document is unusable when non-empty). */
  yamlErrors: Array<{ message: string; line?: number }>;
  /** The raw value of the document (`undefined` for an empty or broken one). */
  raw: unknown;
  /** True for an empty document (for example a trailing `---`). */
  empty: boolean;
  /** Result of validating `raw` against the entity envelope. */
  envelope:
    | { success: true; entity: EntityEnvelope }
    | { success: false; issues: z.core.$ZodIssue[] }
    | undefined;
  /** SHA-256 hex hash of the raw YAML source of this document. */
  contentHash: string;
  /** Resolve the 1-based line of a path inside the document, when known. */
  lineOfPath: (path: ReadonlyArray<string | number>) => number | undefined;
}

/**
 * Parses a YAML string (potentially multi-document) into per-document detail.
 * Never throws.
 */
export function parseDocumentsDetailed(params: {
  content: string;
}): { documents: ParsedDocument[]; fatalError?: string } {
  const { content } = params;
  const lineCounter = new LineCounter();
  let docs: Array<Document.Parsed>;
  try {
    docs = parseAllDocuments(content, { lineCounter }) as Array<Document.Parsed>;
  } catch (error) {
    return {
      documents: [],
      fatalError: `Failed to parse YAML: ${extractErrorMessage(error, "Unknown error")}`,
    };
  }

  const documents: ParsedDocument[] = [];
  for (const [i, doc] of docs.entries()) {
    const startOffset = doc.range?.[0] ?? 0;
    const line = lineCounter.linePos(startOffset).line;
    const endOffset = doc.range?.[1] ?? content.length;
    const lastLine = lineCounter.linePos(Math.max(startOffset, endOffset - 1)).line;
    const lineOfPath = (path: ReadonlyArray<string | number>) => {
      try {
        // Point at the KEY of a mapping entry (`spec:`), not at the first line
        // of its value, so "missing field" findings land on the parent key.
        const parentPath = path.slice(0, -1);
        const last = path.at(-1);
        const parent = path.length > 0 ? doc.getIn([...parentPath], true) : undefined;
        let node: unknown;
        if (isMap(parent) && typeof last === "string") {
          const pair = parent.items.find(
            (item) => isScalar(item.key) && item.key.value === last,
          );
          node = pair?.key;
        } else {
          node = doc.getIn([...path], true);
        }
        const offset = isNode(node) ? node.range?.[0] : undefined;
        if (offset === undefined) return;
        return Math.min(lineCounter.linePos(offset).line, lastLine);
      } catch {
        return;
      }
    };
    const contentHash = computeHash({
      input: documentSource({ content, range: doc.range, isFirst: i === 0 }),
    });
    const base = { documentIndex: i, line, contentHash, lineOfPath };

    const yamlErrors: ParsedDocument["yamlErrors"] = doc.errors.map((e) => ({
      message: e.message,
      line: e.linePos?.[0]?.line,
    }));
    let raw: unknown;
    if (yamlErrors.length === 0) {
      try {
        // Aliases are resolved only here: an unknown one (`pattern: *.log`) or
        // an excessive number of them throws, and only breaks this document.
        raw = doc.toJSON();
      } catch (error) {
        yamlErrors.push({ message: extractErrorMessage(error, "Unknown error"), line });
      }
    }
    if (yamlErrors.length > 0) {
      documents.push({
        ...base,
        yamlErrors,
        raw: undefined,
        empty: false,
        envelope: undefined,
      });
      continue;
    }

    if (raw === null || raw === undefined) {
      documents.push({
        ...base,
        yamlErrors: [],
        raw: undefined,
        empty: true,
        envelope: undefined,
      });
      continue;
    }

    const result = entityEnvelopeSchema.safeParse(raw);
    documents.push({
      ...base,
      yamlErrors: [],
      raw,
      empty: false,
      envelope: result.success
        ? { success: true, entity: result.data }
        : { success: false, issues: result.error.issues },
    });
  }
  return { documents };
}

/**
 * Parses a YAML string (potentially multi-document) into entity envelopes.
 * Never throws — all parse/validation errors are collected in `errors`.
 *
 * @param content - Raw YAML content (may contain multiple docs separated by `---`)
 * @returns Parsed entities and any errors encountered
 */
export function parseEntityDocuments(params: { content: string }): ParseResult {
  const entities: ParsedEntity[] = [];
  const errors: ParseError[] = [];

  const { documents, fatalError } = parseDocumentsDetailed(params);
  if (fatalError !== undefined) {
    errors.push({ documentIndex: 0, message: fatalError });
    return { entities, errors };
  }

  for (const doc of documents) {
    if (doc.yamlErrors.length > 0) {
      errors.push({
        documentIndex: doc.documentIndex,
        message: `YAML parse error: ${doc.yamlErrors.map((e) => e.message).join("; ")}`,
      });
      continue;
    }
    // Skip null/empty documents (e.g., trailing `---`)
    if (doc.empty || doc.envelope === undefined) continue;

    if (!doc.envelope.success) {
      const issues = doc.envelope.issues
        .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
        .join("; ");
      errors.push({
        documentIndex: doc.documentIndex,
        message: `Validation error: ${issues}`,
      });
      continue;
    }

    entities.push({
      entity: doc.envelope.entity,
      contentHash: doc.contentHash,
    });
  }

  return { entities, errors };
}

/**
 * The raw YAML source of one document, without its `---` marker. It uses the
 * range the YAML parser found: splitting the text again would disagree with the
 * parser about a comment before the first `---` or a `--- # comment` line, and
 * then hash the text of another document.
 */
function documentSource({
  content,
  range,
  isFirst,
}: {
  content: string;
  range: Document.Parsed["range"] | null | undefined;
  /** The first document includes the comments above it. */
  isFirst: boolean;
}): string {
  if (!range) return content.trim();
  return content.slice(isFirst ? 0 : range[0], range[2]).replace(/^---/, "").trim();
}

/**
 * Computes a SHA-256 hex hash of a string.
 */
function computeHash(params: { input: string }): string {
  const hasher = new Bun.CryptoHasher("sha256");
  hasher.update(params.input);
  return hasher.digest("hex");
}

export { computeHash };
