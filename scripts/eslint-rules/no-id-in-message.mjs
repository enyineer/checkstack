/**
 * Custom ESLint rule: no-id-in-message (backend and common sources)
 *
 * The sibling of `no-id-as-name` for sentences. An error message, a summary, a
 * title or a description ends up in a toast, a mail, a chat reply, a phone call
 * or an AI answer, and a record's id means nothing there:
 *
 *   throw new ORPCError("NOT_FOUND", { message: `System ${systemId} not found` });
 *   return { summary: `Would resolve incident ${config.incidentId}.` };
 *
 * Say the record's name when it is at hand, else say it without the id
 * (`noLongerExistsText({ thing: "system" })` from `@checkstack/common`). A
 * machine that needs the id gets it in structured data (`data`, `cause`).
 *
 * What counts as a record id (nothing else does, so slugs such as a plugin,
 * strategy or tool id are never reported):
 * - a variable or property named after a record: `systemId`, `sourceSystemId`,
 *   `configurationId`, `resourceIds`, ...;
 * - `record.id` of an object named after a record: `incident.id`;
 * - `id` / `x.id` right after the record's noun in the sentence:
 *   `Team channel ${id}`, `Automation ${input.id}`;
 * - `missingIds` and friends in a sentence that names records;
 * - `${what} ${id} not found`.
 *
 * Log calls and tagged templates (SQL) are not sentences for people.
 */
import { strip, leafName } from "./no-raw-id-display.mjs";

/** The records whose ids are UUIDs (or other opaque keys). */
const RECORDS = [
  "announcement", "anomaly", "application", "assignment", "automation", "call", "config",
  "configuration", "connection", "conversation", "dashboard", "dependency",
  "dwell", "entity", "environment", "group", "incident", "maintenance",
  "memory", "object", "objective", "pattern", "problem", "resource", "role",
  "run", "satellite", "schedule", "slo", "stream", "subscription", "system",
  "team", "user",
];

/** `systemId`, `sourceSystemIds`, `configurationId`: named after a record. */
const RECORD_ID = new RegExp(
  `^(?:${RECORDS.join("|")})Ids?$|^(?:resource|entity|config|system)Key$|[a-z0-9](?:${RECORDS.filter((r) => r !== "entity")
    .map((r) => r[0].toUpperCase() + r.slice(1))
    .join("|")})Ids?$`,
);

const RECORD_OBJECT = new RegExp(`^(?:${RECORDS.filter((r) => !["group", "object", "entity", "resource", "config"].includes(r)).join("|")})$`);

/** The noun a sentence puts right before an id. */
const NOUNS = `(?:${[...RECORDS.filter((r) => !["object", "entity", "resource", "config", "group", "call"].includes(r)), "status page", "team channel", "health check"].join("|")})`;
const NOUN_BEFORE = new RegExp(String.raw`(?:^|[^\w.-])${NOUNS}s?(?: found)?(?: with id)?[\s"'(:#]*$`, "i");
const NOUN_ANYWHERE = new RegExp(String.raw`\b${NOUNS}s?\b`, "i");
const MISSING_AFTER = /^["')]*\s+(?:was |is )?(?:not found|no longer exists|does not exist)/;

/** Lists of readable slugs, never record ids. */
const SLUG_LISTS = ["ruleids", "pluginids", "capabilityids", "stepids", "nodeids", "fieldids"];

/** Properties whose text a person or an agent reads. */
const MESSAGE_KEYS = new Set([
  "body", "description", "detail", "error", "errorMessage", "fix", "hint",
  "label", "message", "note", "problem", "problems", "reason", "subject", "summary", "title",
]);
const MESSAGE_VARIABLE = /(?:^|[a-z])(?:message|Message|summary|Summary)$/;
const MESSAGE_CALLS = new Set(["badRequest", "dryRunProblems", "notFound"]);
const PROBLEM_LISTS = /(?:problems|issues|errors|warnings)$/i;
const LOGGERS = /^(logger|log|console)$|Logger$/;

const isText = (side) => side.type === "Literal" && typeof side.value === "string";

/** The id an inserted expression puts into the text, if it is one. */
function idOf(node) {
  const n = strip(node);
  if (!n) return;
  switch (n.type) {
    case "LogicalExpression": {
      return idOf(n.right) ?? idOf(n.left);
    }
    case "ConditionalExpression": {
      return idOf(n.consequent) ?? idOf(n.alternate);
    }
    case "CallExpression": {
      const callee = strip(n.callee);
      if (callee.type === "Identifier" && callee.name === "String") return idOf(n.arguments[0]);
      if (callee.type === "MemberExpression" && leafName(callee) === "join") return idOf(callee.object);
      return;
    }
    default: {
      return /^(?:id|ids|uuid)$|(?:Id|Ids)$|^(?:resource|entity|config|system)Key$/.test(leafName(n) ?? "") ? n : undefined;
    }
  }
}

function isRecordId({ node, before, after, sentence, followsExpression }) {
  const name = leafName(node);
  if (RECORD_ID.test(name)) return true;
  if (/^[a-z]+Ids$/.test(name) && NOUN_ANYWHERE.test(sentence)) return !SLUG_LISTS.some((list) => name.toLowerCase().endsWith(list));
  if (!/^(?:id|ids|uuid)$/.test(name)) return false;
  if (node.type === "MemberExpression" && RECORD_OBJECT.test(leafName(node.object) ?? "")) return true;
  if (NOUN_BEFORE.test(before)) return true;
  return followsExpression && before === " " && MISSING_AFTER.test(after);
}

function propertyKey(property) {
  return property.key.type === "Identifier" ? property.key.name : property.key.value;
}

function isLogCall(call) {
  const callee = strip(call.callee);
  return callee.type === "MemberExpression" && LOGGERS.test(leafName(callee.object) ?? "");
}

function insideLogCall(node) {
  for (let current = node; current?.parent; current = current.parent) {
    if (current.parent.type === "CallExpression" && isLogCall(current.parent)) return true;
  }
  return false;
}

/** Where the text goes: climbs out of the expressions that only build it. */
function isMessagePosition({ node, words }) {
  let current = node;
  while (current.parent) {
    const parent = current.parent;
    switch (parent.type) {
      case "TaggedTemplateExpression": {
        return false;
      }
      case "Property": {
        return parent.value === current && MESSAGE_KEYS.has(propertyKey(parent));
      }
      case "NewExpression": {
        return (leafName(parent.callee) ?? "").endsWith("Error");
      }
      case "CallExpression": {
        const callee = strip(parent.callee);
        // `super(...)` of an error class.
        if (callee.type === "Super") return true;
        const name = leafName(callee);
        if (MESSAGE_CALLS.has(name)) return true;
        if (name === "push" && callee.type === "MemberExpression") {
          return PROBLEM_LISTS.test(leafName(callee.object) ?? "");
        }
        return false;
      }
      case "VariableDeclarator": {
        return MESSAGE_VARIABLE.test(leafName(parent.id) ?? "");
      }
      case "AssignmentExpression": {
        return MESSAGE_VARIABLE.test(leafName(parent.left) ?? "");
      }
      case "ReturnStatement":
      case "ArrowFunctionExpression": {
        // A returned sentence, not a returned key.
        return words >= 3;
      }
      default: {
        current = parent;
      }
    }
  }
  return false;
}

/** @type {import("eslint").Rule.RuleModule} */
export const noIdInMessage = {
  meta: {
    type: "problem",
    docs: { description: "Disallow writing a record's id into a message a person reads." },
    schema: [],
    messages: {
      idInMessage:
        "`{{expr}}` is a record id inside a message. Use the record's name, or say it without the id (`noLongerExistsText({ thing })` from @checkstack/common). Keep the id in structured data (`data`, `cause`) if a machine needs it.",
    },
  },
  create(context) {
    const source = context.sourceCode;

    function check({ node, quasis, expressions }) {
      const sentence = quasis.join(" ");
      const words = sentence.match(/(?:^|\s)[A-Za-z]{2,}(?=\s|[.,:]|$)/g)?.length ?? 0;
      if (words === 0 || insideLogCall(node) || !isMessagePosition({ node, words })) return;
      for (const [index, expression] of expressions.entries()) {
        const id = idOf(expression);
        if (!id) continue;
        const match = isRecordId({
          node: id,
          before: quasis[index],
          after: quasis[index + 1],
          sentence,
          followsExpression: index > 0,
        });
        if (match) context.report({ node: id, messageId: "idInMessage", data: { expr: source.getText(id) } });
      }
    }

    return {
      TemplateLiteral(node) {
        check({ node, quasis: node.quasis.map((q) => q.value.cooked ?? q.value.raw), expressions: node.expressions });
      },
      BinaryExpression(node) {
        if (node.operator !== "+") return;
        if (isText(node.left)) check({ node, quasis: [node.left.value, ""], expressions: [node.right] });
        else if (isText(node.right)) check({ node, quasis: ["", node.right.value], expressions: [node.left] });
      },
    };
  },
};
