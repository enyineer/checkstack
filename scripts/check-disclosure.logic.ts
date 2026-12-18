/**
 * Pure logic for `bun run check:disclosure`: the three ways a disclosure
 * (a fold, an accordion, a "more options" toggle) is made dishonest.
 *
 *  1. A LITERAL `aria-expanded={true}` / `{false}` / `"true"` / `"false"`: the
 *     attribute then lies as soon as the state changes (the old collapsed row
 *     shipped a hard-coded `false`). Use `useDisclosure` / `Disclosure` /
 *     `SectionCard collapsible`, which derive it from the real state.
 *  2. `<Accordion type="single">` without `collapsible`: once a section is
 *     open it can never be closed again.
 *  3. An `<Accordion key={...}>`: a key derived from data remounts the
 *     accordion whenever the data changes, so sections the user folded pop
 *     open again on every refetch. Control it (`value` + `onValueChange`).
 *  4. A link or button inside `<summary>`: an interactive control inside the
 *     disclosure's own control. Put it beside the `<details>`.
 *  5. A CLICKABLE NON-CONTROL: a plain element (`div`, `span`, `tr`, `li`...)
 *     with `onClick` that is not a native control and does not declare a
 *     `role` AND a keyboard handler (`onKeyDown`/`onKeyUp`/`onKeyPress`). A
 *     mouse-only click target cannot be reached or operated from the
 *     keyboard. Use a `<button>` / link, or add both. A justified exception
 *     (a stop-propagation wrapper, a row whose real control is a link inside
 *     it) is marked with a comment naming the reason, on the line above the
 *     element or inside its opening tag: `// clickable-ok: <reason>` (JSX:
 *     `{/* clickable-ok: <reason> *\/}`). A bare marker without a reason does
 *     not count.
 *
 * It also COUNTS the remaining hand-written (non-literal) `aria-expanded`
 * attributes, so the number can only be driven down on purpose.
 */

import ts from "typescript";

export type DisclosureViolationKind =
  | "literal-aria-expanded"
  | "single-accordion-not-collapsible"
  | "accordion-key"
  | "interactive-in-summary"
  | "clickable-non-control";

export interface DisclosureViolation {
  kind: DisclosureViolationKind;
  line: number;
  message: string;
}

export interface DisclosureReport {
  violations: DisclosureViolation[];
  /** `aria-expanded={expr}` written by hand (not a literal): to migrate over time. */
  handWrittenAriaExpanded: number;
}

const attributeName = (attribute: ts.JsxAttribute): string =>
  ts.isIdentifier(attribute.name)
    ? attribute.name.text
    : attribute.name.getText();

function literalBoolean(initializer: ts.JsxAttribute["initializer"]): boolean {
  if (initializer === undefined) return false;
  if (ts.isStringLiteral(initializer)) {
    return initializer.text === "true" || initializer.text === "false";
  }
  if (ts.isJsxExpression(initializer) && initializer.expression) {
    const { expression } = initializer;
    return (
      expression.kind === ts.SyntaxKind.TrueKeyword ||
      expression.kind === ts.SyntaxKind.FalseKeyword ||
      (ts.isStringLiteralLike(expression) &&
        (expression.text === "true" || expression.text === "false"))
    );
  }
  return false;
}

function stringAttribute(
  attribute: ts.JsxAttribute | undefined,
): string | undefined {
  const initializer = attribute?.initializer;
  if (initializer === undefined) return undefined;
  if (ts.isStringLiteral(initializer)) return initializer.text;
  if (
    ts.isJsxExpression(initializer) &&
    initializer.expression &&
    ts.isStringLiteralLike(initializer.expression)
  ) {
    return initializer.expression.text;
  }
  return undefined;
}

function findAttribute({
  element,
  name,
}: {
  element: ts.JsxOpeningElement | ts.JsxSelfClosingElement;
  name: string;
}): ts.JsxAttribute | undefined {
  return element.attributes.properties.find(
    (property): property is ts.JsxAttribute =>
      ts.isJsxAttribute(property) && attributeName(property) === name,
  );
}

/** Native controls (and elements the browser makes operable): exempt from rule 5. */
const NATIVE_CONTROL_TAGS = new Set([
  "a",
  "button",
  "input",
  "select",
  "textarea",
  "summary",
  "option",
  "area",
  "details",
  "label",
  "form",
  "dialog",
]);

const KEYBOARD_HANDLERS = ["onKeyDown", "onKeyUp", "onKeyPress"];

/** Roles that announce an operable control (not `presentation` / `none`). */
const CONTROL_ROLES = new Set([
  "button",
  "link",
  "menuitem",
  "menuitemcheckbox",
  "menuitemradio",
  "tab",
  "option",
  "checkbox",
  "radio",
  "switch",
  "treeitem",
  "gridcell",
  "row",
  "combobox",
  "slider",
]);

const CLICKABLE_OK = /clickable-ok:[ \t]*[^\s*/}]/;

const INTERACTIVE_TAGS = new Set(["a", "Link", "NavLink", "button", "Button"]);

/** The first link/button tag found anywhere under `node` (a list of JSX children). */
function findInteractiveTag({
  node,
}: {
  node: ts.NodeArray<ts.JsxChild>;
}): string | undefined {
  let found: string | undefined;
  const visit = (child: ts.Node): void => {
    if (found !== undefined) return;
    if (ts.isJsxOpeningElement(child) || ts.isJsxSelfClosingElement(child)) {
      const tag = child.tagName.getText();
      if (INTERACTIVE_TAGS.has(tag)) {
        found = tag;
        return;
      }
    }
    ts.forEachChild(child, visit);
  };
  for (const child of node) visit(child);
  return found;
}

/** Audit one source file. */
export function auditDisclosure({
  fileName,
  sourceText,
}: {
  fileName: string;
  sourceText: string;
}): DisclosureReport {
  const source = ts.createSourceFile(
    fileName,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const violations: DisclosureViolation[] = [];
  let handWritten = 0;
  const lineOf = (node: ts.Node): number =>
    source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;

  // The window an allowlist marker may sit in: the line above the opening tag
  // through the end of the tag (a comment between the attributes counts).
  const hasClickableOk = ({
    node,
  }: {
    node: ts.JsxOpeningElement | ts.JsxSelfClosingElement;
  }): boolean => {
    const lines = sourceText.split("\n");
    const first = Math.max(0, lineOf(node) - 2);
    const last = source.getLineAndCharacterOfPosition(node.getEnd()).line;
    return CLICKABLE_OK.test(lines.slice(first, last + 1).join("\n"));
  };

  const visit = (node: ts.Node): void => {
    if (ts.isJsxAttribute(node) && attributeName(node) === "aria-expanded") {
      if (literalBoolean(node.initializer)) {
        violations.push({
          kind: "literal-aria-expanded",
          line: lineOf(node),
          message:
            "literal aria-expanded: derive it from state (useDisclosure / Disclosure / SectionCard collapsible)",
        });
      } else if (node.initializer !== undefined) {
        handWritten += 1;
      }
    }
    if (
      (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
      node.tagName.getText(source) === "Accordion"
    ) {
      const type = stringAttribute(
        findAttribute({ element: node, name: "type" }),
      );
      if (
        type === "single" &&
        !findAttribute({ element: node, name: "collapsible" })
      ) {
        violations.push({
          kind: "single-accordion-not-collapsible",
          line: lineOf(node),
          message:
            'Accordion type="single" without `collapsible`: an open section can never be closed',
        });
      }
      if (findAttribute({ element: node, name: "key" })) {
        violations.push({
          kind: "accordion-key",
          line: lineOf(node),
          message:
            "Accordion with a key: remounts (and reopens folded sections) when the data changes; control it with value/onValueChange",
        });
      }
    }
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(source);
      const isPlainElement =
        /^[a-z]/.test(tag) && !NATIVE_CONTROL_TAGS.has(tag);
      if (isPlainElement && findAttribute({ element: node, name: "onClick" })) {
        // `role="button"` or a conditional `role={on ? "button" : undefined}`:
        // any control role named in the attribute counts.
        const roleText =
          findAttribute({ element: node, name: "role" })?.initializer?.getText(
            source,
          ) ?? "";
        const operable =
          [...roleText.matchAll(/["']([a-z]+)["']/g)].some(([, role]) =>
            CONTROL_ROLES.has(role ?? ""),
          ) &&
          KEYBOARD_HANDLERS.some((handler) =>
            findAttribute({ element: node, name: handler }),
          );
        if (!operable && !hasClickableOk({ node })) {
          violations.push({
            kind: "clickable-non-control",
            line: lineOf(node),
            message: `<${tag} onClick> is not keyboard-operable: use a <button>/link, or add a control \`role\` AND onKeyDown, or justify it with \`// clickable-ok: <reason>\``,
          });
        }
      }
    }
    if (
      ts.isJsxElement(node) &&
      node.openingElement.tagName.getText(source) === "summary"
    ) {
      const nested = findInteractiveTag({ node: node.children });
      if (nested !== undefined) {
        violations.push({
          kind: "interactive-in-summary",
          line: lineOf(node),
          message: `<${nested}> inside <summary>: an interactive control inside the disclosure's own control; put it beside the <details>`,
        });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return { violations, handWrittenAriaExpanded: handWritten };
}
