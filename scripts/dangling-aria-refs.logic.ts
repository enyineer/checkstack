/**
 * Pure logic of the "no dangling aria reference" guard: an
 * `aria-labelledby="x"` / `aria-describedby={`${p}-x`}` (or the UI kit's
 * `ariaLabelledBy` / `ariaDescribedBy`) written as a literal
 * must point at an element that declares that id (`id=`, or a `FormRow`'s
 * `labelId=` / `errorId=`). A refactor that moves a label into a `FormRow`
 * without carrying its `labelId` leaves the control unnamed for assistive tech
 * while every test stays green.
 */

export interface DanglingAriaRef {
  line: number;
  attribute: string;
  reference: string;
}

const REF = /\b(aria-labelledby|aria-describedby|ariaLabelledBy|ariaDescribedBy)=\{?(?:"([^"]+)"|`([^`]+)`)\}?/g;
const DECLARATION = /(?:\bid|labelId|errorId)=\{?["`]([^"`]+)["`]\}?|[iI]d\w*:\s*["`]([^"`]+)["`]/g;

/** Template holes compare equal whatever they are called (`tab-${item.id}` vs `tab-${id}`). */
const normalize = (text: string): string => text.replaceAll(/\$\{[^}]*\}/g, "${}");

/** The literal aria references of `source` that no `id` / `labelId` / `errorId` in it declares. */
export function findDanglingAriaRefs({ source }: { source: string }): DanglingAriaRef[] {
  const declared = new Set<string>();
  for (const match of source.matchAll(DECLARATION)) {
    declared.add(normalize(match[1] ?? match[2] ?? ""));
  }
  const found: DanglingAriaRef[] = [];
  for (const match of source.matchAll(REF)) {
    const attribute = match[1] ?? "";
    const expression = match[2] ?? match[3] ?? "";
    for (const reference of expression.split(/\s+/).filter(Boolean)) {
      if (declared.has(normalize(reference))) continue;
      found.push({
        line: source.slice(0, match.index).split("\n").length,
        attribute,
        reference,
      });
    }
  }
  return found;
}
