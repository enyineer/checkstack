/**
 * Custom ESLint rule: no-raw-id-display
 *
 * A record's id (a UUID) is never what a user should read. This rule flags code
 * that puts an id where a record's NAME or TITLE belongs:
 *
 *   <span>{team.id}</span>                       // id as text
 *   <Badge label={user.id} />                    // id as a text prop
 *   <p>{ids.join(", ")}</p>                      // list of ids as text
 *   <p>{`Team ${teamId}`}</p>                    // id inside a template
 *   const label = person.name ?? person.id;      // fallback that ends in an id
 *   { value: s.id, label: s.name || s.id }       // picker option label
 *
 * The real bug this guards: an escalation-policy editor showed a saved person
 * target as a raw user UUID because names only resolved for people picked in the
 * same session (`name ?? id`). The fix is to resolve the name (batched per list),
 * show a neutral placeholder while loading and "Unknown <thing>" when the record
 * is gone - never the id.
 *
 * Not flagged: `key`, `value`, `id`, `htmlFor`, `href`/`to`, `data-*`, query
 * keys, function arguments, comparisons - only DISPLAY positions are checked:
 * JSX text children, text-like JSX props (label, title, placeholder, aria-label,
 * description, tooltip, ...) and text-like object properties (label, title,
 * description, ...), plus the "name ?? id" fallback shape anywhere.
 *
 * Plugin-DEFINED ids (a collector, strategy, trigger, action, problem kind,
 * resource type, access rule, widget, ...) get three more checks, because a user
 * must read the definition's display name, never its id:
 *
 *   <IdText value={row.collectorId} />          // id used as the label
 *   resourceType.split(".").at(-1)              // a noun guessed from an id
 *   const label = names[id] ?? ownerPluginId;   // (already: fallback ends in an id)
 *
 * Use `<DefinitionName namespace="..." id={...} />` (display-name registry,
 * `@checkstack/frontend-api`). When showing the raw id IS the point (a
 * "Technical details" disclosure, a user-authored id), allowlist it with a
 * reason, either on the element - `data-id-display="why"` - or with a comment on
 * the line above: `// id-display: why`.
 *
 * In pure `*.logic.ts` files the rule runs with `{ definitionOnly: true }`: only
 * plugin-defined ids are flagged there (a label built from `collectorId`, a
 * `strategyId ?? ...` fallback), because that is where view-model code builds
 * the text a component shows.
 *
 * Escape hatch for legitimate id display (API tokens, request/trace ids, an id
 * in a developer tool): render it through `<IdText value={id} />` (or
 * `<CopyableValue>`) from `@checkstack/ui` - the value goes in a `value` prop,
 * which this rule does not read, and the component marks the DOM node so the
 * E2E id-leak guard ignores it. Only when neither fits, disable the rule with a
 * reason: `// eslint-disable-next-line checkstack/no-raw-id-display -- <why>`.
 */

/** `id`, `ids`, `fooId`, `fooIds`, `uuid`: an identifier that carries an id. */
export const ID_NAME =
  /^(id|ids|uuid|[a-z][A-Za-z0-9]*(Id|Ids|Uuid)|systemKey|entityKey|resourceKey|configKey)$/;

/**
 * An identifier that carries a plugin-DEFINED id: what a plugin declares and
 * registers (not a database row id). Its display name lives in the owning
 * plugin's display-name namespace.
 */
const DEFINITION_ID = new RegExp(
  [
    "^(plugin|owner|provider|strategy|collector|trigger|action|artifact|kind|widget|source|backend|capability|rule|event|outcome|dataSource)Id$",
    "^(namespace|resourceType|qualifiedId|qualifiedKind|objectType|artifactType|kind|dataSourceId)$",
    "(Plugin|Provider|Strategy|Collector|Trigger|Action|Kind|Widget|Source|Backend|Capability|Rule|Event|Outcome)Id$",
    "(ArtifactType|ResourceType|QualifiedId|Namespace)$",
  ].join("|"),
);

/** An identifier that carries a human-readable name (the "good" side of a fallback). */
export const NAME_ISH = /(name|label|title|text|display|description|summary)/i;

/** JSX props whose value is shown to the user as text. */
const DISPLAY_PROPS = new Set([
  "children",
  "label",
  "title",
  "placeholder",
  "description",
  "tooltip",
  "text",
  "subtitle",
  "heading",
  "hint",
  "caption",
  "message",
  "alt",
  "noun",
  "aria-label",
  "aria-description",
  "aria-valuetext",
]);
const DISPLAY_PROP_SUFFIX =
  /(Label|Title|Description|Tooltip|Text|Placeholder|Message|Hint|Heading|Caption)$/;

/** Object-literal keys that are display text (picker options, columns, ...). */
const DISPLAY_KEYS = new Set([
  "label",
  "title",
  "description",
  "text",
  "placeholder",
  "displayName",
  "tooltip",
  "subtitle",
  "heading",
  "hint",
  "caption",
]);

/** String methods that keep an id recognizable (a truncated uuid is still a uuid). */
const ID_PRESERVING_METHODS = new Set([
  "toString",
  "slice",
  "substring",
  "substr",
  "toUpperCase",
  "toLowerCase",
  "trim",
  "padStart",
  "padEnd",
]);

export function strip(node) {
  let current = node;
  for (;;) {
    switch (current?.type) {
      case "TSNonNullExpression":
      case "TSAsExpression":
      case "TSSatisfiesExpression":
      case "TSTypeAssertion":
      case "ChainExpression": {
        current = current.expression;
        break;
      }
      default: {
        return current;
      }
    }
  }
}

export function leafName(node) {
  const n = strip(node);
  if (n?.type === "Identifier") return n.name;
  if (n?.type === "MemberExpression" && !n.computed) {
    return n.property.type === "Identifier" ? n.property.name : undefined;
  }
  return;
}

/**
 * Names that match the id pattern but are not record ids: `refId` is the short
 * letter ("A", "B") that labels a query in a panel editor.
 */
const NOT_A_RECORD_ID = new Set(["refId"]);

/** `errors.systemId` is a form field's validation MESSAGE, not an id. */
const MESSAGE_CONTAINERS = new Set(["errors", "fieldErrors", "touched"]);

export function isIdExpr(node) {
  const n = strip(node);
  if (
    n?.type === "MemberExpression" &&
    MESSAGE_CONTAINERS.has(leafName(n.object) ?? "")
  ) {
    return false;
  }
  const name = leafName(node);
  return (
    name !== undefined && ID_NAME.test(name) && !NOT_A_RECORD_ID.has(name)
  );
}

/** The record's own primary key. */
const RECORD_PK = new Set(["id", "uuid"]);

export function isNameish(node) {
  const n = strip(node);
  if (!n) return false;
  if (n.type === "LogicalExpression") return isNameish(n.left) || isNameish(n.right);
  if (n.type === "ConditionalExpression") {
    return isNameish(n.consequent) || isNameish(n.alternate);
  }
  // A lookup by id (`names[id] ?? id`, `names.get(id) ?? id`) resolves a name.
  if (n.type === "MemberExpression" && n.computed) return true;
  if (
    n.type === "CallExpression" &&
    strip(n.callee).type === "MemberExpression" &&
    strip(n.callee).property.name === "get"
  ) {
    return true;
  }
  const name = leafName(n);
  return name !== undefined && NAME_ISH.test(name) && !ID_NAME.test(name);
}

/** Does evaluating this expression as display text surface an id? Returns the offending node. */
function findIdLeak(node) {
  const n = strip(node);
  if (!n) return;
  if (isIdExpr(n)) return n;
  switch (n.type) {
    case "LogicalExpression": {
      // `id && <X/>`: the left of `&&` is a guard, only the right is displayed.
      if (n.operator === "&&") return findIdLeak(n.right);
      return findIdLeak(n.left) ?? findIdLeak(n.right);
    }
    case "ConditionalExpression": {
      // The test is a guard, never displayed.
      return findIdLeak(n.consequent) ?? findIdLeak(n.alternate);
    }
    case "BinaryExpression": {
      return n.operator === "+"
        ? (findIdLeak(n.left) ?? findIdLeak(n.right))
        : undefined;
    }
    case "TemplateLiteral": {
      for (const expression of n.expressions) {
        const leak = findIdLeak(expression);
        if (leak) return leak;
      }
      return;
    }
    case "CallExpression": {
      const callee = strip(n.callee);
      if (callee.type === "Identifier" && callee.name === "String") {
        return n.arguments[0] ? findIdLeak(n.arguments[0]) : undefined;
      }
      if (callee.type === "MemberExpression" && !callee.computed) {
        const method = callee.property.name;
        if (method === "join") {
          const target = strip(callee.object);
          if (isIdExpr(target)) return target;
          // `items.map((x) => x.id).join(", ")`
          if (
            target.type === "CallExpression" &&
            strip(target.callee).type === "MemberExpression" &&
            strip(target.callee).property.name === "map"
          ) {
            const callback = target.arguments[0];
            if (
              callback &&
              (callback.type === "ArrowFunctionExpression" ||
                callback.type === "FunctionExpression") &&
              callback.body.type !== "BlockStatement" &&
              isIdExpr(callback.body)
            ) {
              return callback.body;
            }
          }
          return;
        }
        if (ID_PRESERVING_METHODS.has(method)) return findIdLeak(callee.object);
      }
      return;
    }
    default: {
      return;
    }
  }
}

function isDisplayProp(name) {
  return DISPLAY_PROPS.has(name) || DISPLAY_PROP_SUFFIX.test(name);
}

/** Children that render something (not whitespace-only text). */
function meaningfulChildren({ element }) {
  return element.children.filter(
    (child) =>
      !(child.type === "JSXText" && child.value.trim() === "") &&
      !(
        child.type === "JSXExpressionContainer" &&
        child.expression.type === "JSXEmptyExpression"
      ),
  );
}


/**
 * `<div><p>{name}</p><p><IdText value={x.id} /></p></div>`: the id sits
 * alone in a (wrapped) line AFTER a sibling element that holds the name.
 * A labeled id inline in a sentence ("Request id: <IdText/>") has text
 * beside it and is not a subtitle.
 */
function isSubtitle({ node }) {
  let current = node;
  while (
    current.parent?.type === "JSXElement" &&
    current.parent.openingElement.name.type === "JSXIdentifier" &&
    /^[a-z]/.test(current.parent.openingElement.name.name) &&
    meaningfulChildren({ element: current.parent }).length === 1
  ) {
    current = current.parent;
  }
  const container = current.parent;
  if (container?.type !== "JSXElement") return false;
  const siblings = meaningfulChildren({ element: container });
  const index = siblings.indexOf(current);
  return index > 0 && siblings.slice(0, index).some((s) => s.type !== "JSXText");
}


/** Is there a `// id-display: <reason>` comment on the line above `node` (or the same line)? */
function hasIdDisplayComment({ source, node }) {
  const line = node.loc.start.line;
  return source.getAllComments().some(
    (comment) =>
      /\bid-display:\s*\S/.test(comment.value) &&
      (comment.loc.end.line === line - 1 || comment.loc.end.line === line),
  );
}

/** `data-id-display="reason"` (a non-empty string) on the element or any ancestor element. */
function hasIdDisplayAttribute({ node }) {
  for (let current = node; current; current = current.parent) {
    if (current.type !== "JSXElement") continue;
    const attr = current.openingElement.attributes.find(
      (a) => a.type === "JSXAttribute" && a.name.name === "data-id-display",
    );
    if (attr?.value?.type === "Literal" && String(attr.value.value).trim() !== "") {
      return true;
    }
  }
  return false;
}

/** @type {import("eslint").Rule.RuleModule} */
export const noRawIdDisplay = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow showing a record's raw id where its name or title belongs.",
    },
    schema: [
      {
        type: "object",
        properties: { definitionOnly: { type: "boolean" } },
        additionalProperties: false,
      },
    ],
    messages: {
      rawId:
        "`{{expr}}` is a record id and would be shown to the user as text. Resolve and show the record's name (placeholder while loading, 'Unknown <thing>' when missing), never the id. For legitimate id display use <IdText value={...} /> from @checkstack/ui.",
      idAsHeading:
        "`<{{component}}>` is the whole heading: an id or key is content, never a title. Show the record's display name as the heading and the id as small secondary text.",
      idSubtitle:
        "`<{{component}}>` with the id `{{expr}}` puts a record id under its name as a subtitle. A UUID is never row content: show it only in the record's detail view (or an explicit copy action). If the value is a human-readable key (a slug, never a UUID), say so with kind=\"key\".",
      definitionIdLabel:
        "`<{{component}}>` shows the plugin-defined id `{{expr}}` as text. A user reads the definition's display name: use <DefinitionName namespace=... id={...} /> (display-name registry). If the raw id is the point, allowlist it with a reason: data-id-display=\"why\" on the element or a `// id-display: why` comment on the line above.",
      splitDefinitionId:
        "`{{expr}}.split(...)` guesses a name from a plugin-defined id. Resolve the display name (<DefinitionName/> or the display-name registry) instead of parsing the id. If this is not display code, say so with `// id-display: why` on the line above.",
      idFallback:
        "Fallback to a raw id: `{{expr}}` shows the id when the name is missing. Show a neutral placeholder or 'Unknown <thing>' instead.",
    },
  },
  create(context) {
    const reported = new WeakSet();
    const source = context.sourceCode;
    // `definitionOnly`: pure `*.logic.ts` view-model code. Only a plugin-DEFINED
    // id (collector, strategy, kind, ...) is flagged there; record ids stay a
    // component concern.
    const definitionOnly = context.options[0]?.definitionOnly === true;

    function report({ node, fallback }) {
      if (reported.has(node)) return;
      if (definitionOnly && !DEFINITION_ID.test(leafName(strip(node)) ?? "")) return;
      reported.add(node);
      // `// id-display: <reason>` on the line above (or the same line) allowlists it.
      if (hasIdDisplayComment({ source, node })) return;
      context.report({
        node,
        messageId: fallback ? "idFallback" : "rawId",
        data: { expr: source.getText(node) },
      });
    }

    function checkDisplay({ expression }) {
      if (!expression || expression.type === "JSXEmptyExpression") return;
      const leak = findIdLeak(expression);
      if (leak) report({ node: leak, fallback: false });
    }

    /** `name ?? id` / `name || id` / `name ? name : id` anywhere. */
    function checkFallback({ node }) {
      if (node.type === "LogicalExpression") {
        if (node.operator !== "??" && node.operator !== "||") return;
        if (isIdExpr(node.right) && isNameish(node.left)) {
          report({ node: strip(node.right), fallback: true });
        }
        return;
      }
      if (isIdExpr(node.alternate) && isNameish(node.consequent)) {
        report({ node: strip(node.alternate), fallback: true });
      }
    }

    /** `<h3><IdText value={ns.id} /></h3>`: an id standing in as the title. */
    function checkHeading({ node }) {
      const name = node.openingElement.name;
      if (name.type !== "JSXIdentifier" || !/^h[1-6]$/.test(name.name)) return;
      const meaningful = node.children.filter(
        (child) => !(child.type === "JSXText" && child.value.trim() === ""),
      );
      const only = meaningful.length === 1 ? meaningful[0] : undefined;
      if (only?.type !== "JSXElement") return;
      const inner = only.openingElement.name;
      if (
        inner.type === "JSXIdentifier" &&
        (inner.name === "IdText" || inner.name === "CopyableValue")
      ) {
        context.report({
          node: only,
          messageId: "idAsHeading",
          data: { component: inner.name },
        });
      }
    }

    function checkIdSubtitle({ node }) {
      const name = node.openingElement.name;
      // `CopyableValue` is an explicit, labeled copy action: not a subtitle.
      if (name.type !== "JSXIdentifier" || name.name !== "IdText") return;
      const attrs = node.openingElement.attributes;
      const kind = attrs.find(
        (a) => a.type === "JSXAttribute" && a.name.name === "kind",
      );
      if (kind?.value?.type === "Literal" && kind.value.value === "key") return;
      const value = attrs.find(
        (a) => a.type === "JSXAttribute" && a.name.name === "value",
      );
      if (value?.value?.type !== "JSXExpressionContainer") return;
      // Only the record's OWN primary key (`x.id`, `uuid`): a labeled trace
      // or client id is content, a bare `.id` under a name is a row subtitle.
      if (!RECORD_PK.has(leafName(value.value.expression) ?? "")) return;
      if (!isSubtitle({ node })) return;
      context.report({
        node,
        messageId: "idSubtitle",
        data: {
          component: name.name,
          expr: source.getText(value.value.expression),
        },
      });
    }

    /** `<IdText value={row.collectorId} />`: a plugin-defined id used as the label. */
    function checkDefinitionIdLabel({ node }) {
      const name = node.openingElement.name;
      if (
        name.type !== "JSXIdentifier" ||
        (name.name !== "IdText" && name.name !== "CopyableValue")
      ) {
        return;
      }
      const value = node.openingElement.attributes.find(
        (a) => a.type === "JSXAttribute" && a.name.name === "value",
      );
      if (value?.value?.type !== "JSXExpressionContainer") return;
      const leaf = leafName(value.value.expression);
      if (leaf === undefined || !DEFINITION_ID.test(leaf)) return;
      if (hasIdDisplayAttribute({ node }) || hasIdDisplayComment({ source, node })) return;
      context.report({
        node,
        messageId: "definitionIdLabel",
        data: {
          component: name.name,
          expr: source.getText(value.value.expression),
        },
      });
    }

    /** `resourceType.split(".")`: a noun guessed from a plugin-defined id. */
    function checkSplit({ node }) {
      const callee = strip(node.callee);
      if (
        callee.type !== "MemberExpression" ||
        callee.computed ||
        callee.property.name !== "split"
      ) {
        return;
      }
      const arg = node.arguments[0];
      if (!arg || arg.type !== "Literal" || arg.value !== ".") return;
      const leaf = leafName(callee.object);
      if (leaf === undefined) return;
      if (!(DEFINITION_ID.test(leaf) || ID_NAME.test(leaf))) return;
      if (hasIdDisplayComment({ source, node })) return;
      context.report({
        node,
        messageId: "splitDefinitionId",
        data: { expr: source.getText(callee.object) },
      });
    }

    return {
      CallExpression(node) {
        checkSplit({ node });
      },
      JSXElement(node) {
        checkHeading({ node });
        checkIdSubtitle({ node });
        checkDefinitionIdLabel({ node });
      },
      JSXExpressionContainer(node) {
        const parent = node.parent;
        if (parent.type === "JSXElement" || parent.type === "JSXFragment") {
          checkDisplay({ expression: node.expression });
        }
      },
      JSXAttribute(node) {
        if (node.name.type !== "JSXIdentifier") return;
        if (!isDisplayProp(node.name.name)) return;
        if (node.value?.type === "JSXExpressionContainer") {
          checkDisplay({ expression: node.value.expression });
        }
      },
      Property(node) {
        if (node.parent.type !== "ObjectExpression" || node.computed) return;
        const key =
          node.key.type === "Identifier"
            ? node.key.name
            : node.key.type === "Literal"
              ? String(node.key.value)
              : undefined;
        if (key && DISPLAY_KEYS.has(key)) checkDisplay({ expression: node.value });
      },
      LogicalExpression(node) {
        checkFallback({ node });
      },
      ConditionalExpression(node) {
        checkFallback({ node });
      },
    };
  },
};
