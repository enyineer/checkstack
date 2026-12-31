/**
 * Custom ESLint rule: no-id-as-name (backend and common sources)
 *
 * The sibling of `no-raw-id-display` for code without JSX. A record's id is
 * never its name, also not in text that is STORED or SENT: a problem title, a
 * notification, a chat card, a phone call, an export, an AI answer. This rule
 * flags the shapes that put an id where a name belongs:
 *
 *   const title = configName ?? configId;        // fallback that ends in an id
 *   const label = names.get(id) || id;
 *   let systemName = systemId;                   // id first, name "later"
 *   const { environmentName = environmentId } = x;
 *   return { systemName: input.systemId };       // id stored as a name
 *   "{{ payload.systemName | default(payload.systemId) }}"
 *
 * When a name cannot be resolved, use the last known one, else
 * `unknownName({ thing })` from `@checkstack/common`, or leave the name out.
 *
 * Arguments of a logger or console call are for operators and are not flagged.
 */
import { ID_NAME, NAME_ISH, isIdExpr, isNameish, leafName, strip } from "./no-raw-id-display.mjs";

/** `name`, `label`, `title`, `systemName`, ... but not `nameId`. */
function isNameKey(name) {
  return (
    name !== undefined &&
    /^(name|label|title|displayName|[a-z]\w*(Name|Label|Title))$/.test(name) &&
    !ID_NAME.test(name) &&
    !TECHNICAL_NAME.test(name)
  );
}

/** A variable that will be read as a name. */
function isNameTarget(node) {
  const name = node?.type === "Identifier" ? node.name : leafName(node);
  return name !== undefined && NAME_ISH.test(name) && !ID_NAME.test(name) && !TECHNICAL_NAME.test(name);
}

/** A template default that renders the id when the name is missing. */
const TEMPLATE_ID_DEFAULT = /(name|label|title)\s*\|\s*default\(\s*[\w.]*(Id|\.id)\s*\)/i;

/** Names that are technical identifiers themselves: nothing a person reads as a record's name. */
const TECHNICAL_NAME = /^(packageName|fileName|toolName|queueName|localName|secretName|\w+SecretName)$/;

/** A table that translates ids into ids (renames, aliases): its fallback is an id on purpose. */
const ID_TRANSLATION = /(Ids|IDS|[Aa]lias|ALIAS|[Ll]egacy|LEGACY)/;

/** Readable slugs and DOM attributes that only look like record ids. */
const NOT_A_RECORD = /^(pluginId|\w+PluginId|testId)$/;

function isRecordKey(node) {
  return isIdExpr(node) && !NOT_A_RECORD.test(leafName(node));
}

/** `schema.table.strategyId`: a column in a select, not a value. */
function isColumn(node) {
  let current = strip(node);
  while (current?.type === "MemberExpression") current = strip(current.object);
  return current?.type === "Identifier" && current.name === "schema";
}

/** `resolveName(id)` (also awaited) is a name as much as `record.name`. */
function isName(node) {
  let n = strip(node);
  if (n?.type === "LogicalExpression") return isName(n.left) || isName(n.right);
  if (n?.type === "AwaitExpression") n = strip(n.argument);
  if (n?.type === "CallExpression") {
    const callee = leafName(n.callee);
    if (callee !== undefined && NAME_ISH.test(callee) && !ID_NAME.test(callee)) return true;
  }
  return isNameish(n);
}

/** `record.packageName`, `aliasIds.get(id)`, `parts[0]`: not a name that an id stands in for. */
function isNoName(node) {
  const n = strip(node);
  if (n?.type === "LogicalExpression") return isNoName(n.left);
  if (n?.type === "MemberExpression" && n.computed) {
    return n.property.type === "Literal" && typeof n.property.value === "number"
      ? true
      : ID_TRANSLATION.test(leafName(n.object) ?? "");
  }
  if (n?.type === "CallExpression" && strip(n.callee).type === "MemberExpression") {
    return ID_TRANSLATION.test(leafName(strip(n.callee).object) ?? "");
  }
  return TECHNICAL_NAME.test(leafName(n) ?? "");
}

/** An id that names its record (`systemId`), not the bare `.id` of a definition (`tool.id`). */
function isRecordId(node) {
  return isRecordKey(node) && !["id", "ids", "uuid"].includes(leafName(node)) && !isColumn(node);
}

const LOGGERS = /^(logger|log|console)$|Logger$/;

function isLogArgument(node) {
  for (let current = node; current?.parent; current = current.parent) {
    const parent = current.parent;
    if (parent.type !== "CallExpression" || parent.callee === current) continue;
    const callee = strip(parent.callee);
    if (callee.type === "MemberExpression" && LOGGERS.test(leafName(callee.object) ?? "")) {
      return true;
    }
  }
  return false;
}

/** @type {import("eslint").Rule.RuleModule} */
export const noIdAsName = {
  meta: {
    type: "problem",
    docs: { description: "Disallow using a record's id as its name in backend and common code." },
    schema: [],
    messages: {
      idAsName:
        "`{{expr}}` is a record id used as a name. A person may read it (title, message, notification, AI answer). Use the resolved or last known name, else `unknownName({ thing })` from @checkstack/common, or leave the name out.",
    },
  },
  create(context) {
    const source = context.sourceCode;

    function report({ node }) {
      if (isLogArgument(node)) return;
      context.report({ node, messageId: "idAsName", data: { expr: source.getText(node) } });
    }

    function checkTarget({ target, value }) {
      if (value && isNameTarget(target) && isRecordKey(value)) report({ node: strip(value) });
    }

    function checkText({ node, text }) {
      if (TEMPLATE_ID_DEFAULT.test(text)) report({ node });
    }

    return {
      LogicalExpression(node) {
        if (node.operator !== "??" && node.operator !== "||") return;
        if (isRecordKey(node.right) && isName(node.left) && !isNoName(node.left)) report({ node: strip(node.right) });
      },
      ConditionalExpression(node) {
        if (isRecordKey(node.alternate) && isName(node.consequent) && !isNoName(node.consequent)) {
          report({ node: strip(node.alternate) });
        }
      },
      VariableDeclarator(node) {
        checkTarget({ target: node.id, value: node.init });
      },
      AssignmentPattern(node) {
        checkTarget({ target: node.left, value: node.right });
      },
      AssignmentExpression(node) {
        checkTarget({ target: node.left, value: node.right });
      },
      Property(node) {
        if (node.parent.type !== "ObjectExpression" || node.computed) return;
        const key = node.key.type === "Identifier" ? node.key.name : node.key.value;
        if (typeof key === "string" && isNameKey(key) && isRecordId(node.value)) {
          report({ node: strip(node.value) });
        }
      },
      Literal(node) {
        if (typeof node.value === "string") checkText({ node, text: node.value });
      },
      TemplateElement(node) {
        checkText({ node, text: node.value.raw });
      },
    };
  },
};
