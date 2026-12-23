import { isBrandedInstance } from "@checkstack/common";
import type { SourcePosition, SourceRange } from "./types";

const TEMPLATE_ERROR_BRAND = Symbol.for("checkstack.template-engine.TemplateError");

/**
 * Base error for all template-engine failures. Always carries a source
 * range so editors can render an inline marker.
 */
export class TemplateError extends Error {
  /** Recognized by `instanceof` across copies of this package. */
  readonly [TEMPLATE_ERROR_BRAND] = true as const;

  static [Symbol.hasInstance](value: unknown): boolean {
    return isBrandedInstance({
      self: this,
      base: TemplateError,
      brand: TEMPLATE_ERROR_BRAND,
      value,
    });
  }

  readonly range: SourceRange;
  readonly source: string;

  constructor(args: {
    message: string;
    source: string;
    range: SourceRange;
  }) {
    super(args.message);
    this.name = "TemplateError";
    this.range = args.range;
    this.source = args.source;
  }
}

/**
 * @public Thrown while a template is parsed; a caller catches it to show where.
 */
export class TemplateParseError extends TemplateError {
  constructor(args: {
    message: string;
    source: string;
    range: SourceRange;
  }) {
    super(args);
    this.name = "TemplateParseError";
  }
}

/**
 * @public Thrown while a template is rendered; a caller catches it to show where.
 */
export class TemplateRenderError extends TemplateError {
  /** Path of access that failed, when the failure was a missing reference. */
  readonly path?: string;

  constructor(args: {
    message: string;
    source: string;
    range: SourceRange;
    path?: string;
  }) {
    super(args);
    this.name = "TemplateRenderError";
    this.path = args.path;
  }
}

/**
 * @public Thrown for a filter nobody registered; a caller catches it to name the
 * filter.
 */
export class UnknownFilterError extends TemplateRenderError {
  readonly filterName: string;

  constructor(args: {
    filterName: string;
    source: string;
    range: SourceRange;
  }) {
    super({
      message: `Unknown filter "${args.filterName}"`,
      source: args.source,
      range: args.range,
    });
    this.name = "UnknownFilterError";
    this.filterName = args.filterName;
  }
}

/**
 * Construct a single-point range — useful when the parser knows where
 * something went wrong but not where the offending construct ended.
 */
export function pointRange(pos: SourcePosition): SourceRange {
  return { start: pos, end: pos };
}
