/**
 * ESLint rule: porcelain-visual-rules
 *
 * Enforces the Checkstack Porcelain visual language in Tailwind class strings:
 * flat opaque surfaces, semantic design tokens only, no decorative effects.
 * It flags, per class token:
 *
 *   - gradients            `bg-gradient-*`, `bg-linear-*`, `from-*`, `via-*`, `to-*`
 *   - shadows              `shadow-*`, `drop-shadow-*` (except the floating
 *                          token `shadow-float` and `shadow-none`)
 *   - blur filters         `backdrop-blur*`, `blur-*`
 *   - glow / aurora        any token containing `glow` or `aurora`
 *   - raw palette colours  `bg-violet-500`, `text-blue-400/50`, `text-white`, ...
 *   - arbitrary colours    `bg-[#123456]`, `text-[rgb(...)]`
 *   - `rounded-full`       except on avatar-marked elements
 *   - status stripes       `border-l-2..9` / `border-s-*` (thick left border)
 *   - infinite animations  `animate-pulse|spin|ping|bounce` unless guarded by
 *                          `isLowPower` / `reduceMotion` in the same expression
 *
 * ## Where it looks
 *
 *   - JSX `className` / `class` attribute values (string literals, template
 *     literal quasis, logical / conditional branches).
 *   - Arguments of class helpers (`cn`, `clsx`, `cva`, `twMerge`, `twJoin`,
 *     `classNames`, `tv`), including object keys (clsx conditionals) and nested
 *     object values (cva variants).
 *   - Initialisers of variables and object properties whose name ends
 *     (case-insensitively) in `class`, `className(s)`, `classes`, `cls`,
 *     `style(s)`, `chip`, `pill`, `variant(s)` or `tone(s)` - style maps such
 *     as `pillToneStyles` and constants such as `NEUTRAL_CHIP`.
 *
 * ## Escape hatches
 *
 *   - Avatars may use `rounded-full`: put the class on an element whose name
 *     contains `Avatar`, on an element with a `data-avatar` attribute, or inside
 *     a function / variable whose name contains `avatar`.
 *   - An animation is accepted when the literal sits behind a guard, e.g.
 *     `!isLowPower && "animate-spin"` or `reduceMotion ? "" : "animate-pulse"`.
 *     When the guard lives elsewhere, disable the line WITH a reason:
 *     `// eslint-disable-next-line checkstack/porcelain-visual-rules -- spinner is hidden when isLowPower (see Spinner.tsx)`.
 *   - `allowedClasses` / `allowedShadows` options for project-specific tokens.
 */

import {
  DEFAULT_ALLOWED_SHADOWS,
  classifyClassString,
} from "../class-tokens.mjs";

const DEFAULT_CLASS_HELPERS = [
  "cn",
  "clsx",
  "cva",
  "twMerge",
  "twJoin",
  "classNames",
  "tv",
];

const DEFAULT_GUARD_IDENTIFIERS = [
  "isLowPower",
  "reduceMotion",
  "prefersReducedMotion",
];

/** Names whose initialiser is treated as a class string container. */
const CLASS_CONTAINER_NAME_REGEX =
  /(?:class(?:names?|es)?|cls|styles?|chip|pill|variants?|tones?)$/i;

const AVATAR_REGEX = /avatar/i;

/**
 * Does an AST node reference one of the guard identifiers?
 * @param {object | null | undefined} node
 * @param {Set<string>} guards
 * @returns {boolean}
 */
function referencesGuard(node, guards) {
  if (!node || typeof node !== "object") return false;
  switch (node.type) {
    case "Identifier": {
      return guards.has(node.name);
    }
    case "UnaryExpression": {
      return referencesGuard(node.argument, guards);
    }
    case "LogicalExpression":
    case "BinaryExpression": {
      return (
        referencesGuard(node.left, guards) || referencesGuard(node.right, guards)
      );
    }
    case "MemberExpression": {
      return (
        referencesGuard(node.object, guards) ||
        (node.computed
          ? referencesGuard(node.property, guards)
          : node.property.type === "Identifier" &&
            guards.has(node.property.name))
      );
    }
    case "CallExpression": {
      return (
        referencesGuard(node.callee, guards) ||
        node.arguments.some((argument) => referencesGuard(argument, guards))
      );
    }
    default: {
      return false;
    }
  }
}

/**
 * True when the literal is (through transparent wrappers) an operand of a
 * logical expression or a branch of a conditional controlled by a guard.
 * @param {object} literalNode
 * @param {Set<string>} guards
 * @returns {boolean}
 */
function isGuarded(literalNode, guards) {
  let current = literalNode;
  let parent = current.parent;
  while (parent) {
    switch (parent.type) {
      case "LogicalExpression": {
        if (parent.right === current && referencesGuard(parent.left, guards)) {
          return true;
        }
        break;
      }
      case "ConditionalExpression": {
        if (
          (parent.consequent === current || parent.alternate === current) &&
          referencesGuard(parent.test, guards)
        ) {
          return true;
        }
        break;
      }
      case "Property": {
        // clsx object form: `{ "animate-spin": !isLowPower }`.
        return parent.key === current && referencesGuard(parent.value, guards);
      }
      case "TemplateLiteral":
      case "JSXExpressionContainer":
      case "TSAsExpression":
      case "TSSatisfiesExpression": {
        break;
      }
      default: {
        return false;
      }
    }
    current = parent;
    parent = current.parent;
  }
  return false;
}

/**
 * Get a readable name for a JSX element name node.
 * @param {object | undefined} nameNode
 * @returns {string}
 */
function jsxName(nameNode) {
  if (!nameNode) return "";
  if (nameNode.type === "JSXIdentifier") return nameNode.name;
  if (nameNode.type === "JSXMemberExpression") {
    return `${jsxName(nameNode.object)}.${jsxName(nameNode.property)}`;
  }
  if (nameNode.type === "JSXNamespacedName") {
    return `${nameNode.namespace.name}:${nameNode.name.name}`;
  }
  return "";
}

/**
 * Is this literal used on an avatar-marked element (or inside an avatar
 * component / variable)?
 * @param {object} node
 * @returns {boolean}
 */
function isAvatarContext(node) {
  let current = node.parent;
  while (current) {
    if (current.type === "JSXOpeningElement") {
      if (AVATAR_REGEX.test(jsxName(current.name))) return true;
      const marked = current.attributes.some(
        (attribute) =>
          attribute.type === "JSXAttribute" &&
          attribute.name?.type === "JSXIdentifier" &&
          (attribute.name.name === "data-avatar" ||
            (attribute.name.name === "data-shape" &&
              attribute.value?.type === "Literal" &&
              attribute.value.value === "avatar")),
      );
      if (marked) return true;
    }
    if (
      (current.type === "FunctionDeclaration" ||
        current.type === "FunctionExpression") &&
      current.id &&
      AVATAR_REGEX.test(current.id.name)
    ) {
      return true;
    }
    if (
      current.type === "VariableDeclarator" &&
      current.id.type === "Identifier" &&
      AVATAR_REGEX.test(current.id.name)
    ) {
      return true;
    }
    current = current.parent;
  }
  return false;
}

/**
 * Name of the callee for a class-helper call, if it is a plain or member call.
 * @param {object} callee
 * @returns {string | undefined}
 */
function calleeName(callee) {
  if (callee.type === "Identifier") return callee.name;
  if (
    callee.type === "MemberExpression" &&
    !callee.computed &&
    callee.property.type === "Identifier"
  ) {
    return callee.property.name;
  }
  return;
}

/**
 * Name of a property key (identifier or string literal).
 * @param {object} key
 * @returns {string | undefined}
 */
function propertyKeyName(key) {
  if (key.type === "Identifier") return key.name;
  if (key.type === "Literal" && typeof key.value === "string") return key.value;
  return;
}

/** @type {import("eslint").Rule.RuleModule} */
export const porcelainVisualRules = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Enforce the Porcelain visual language in Tailwind class strings: flat surfaces, design tokens only, no gradients, glows, blurs, raw palette colours or status stripes.",
      recommended: true,
      url: "https://enyineer.github.io/checkstack/developer-guide/frontend/ui-guards/",
    },
    messages: {
      gradient:
        "'{{token}}' is a gradient. Porcelain surfaces are flat: use a solid token background (bg-surface, bg-surface-inset, bg-background).",
      shadow:
        "'{{token}}' adds elevation. Resting surfaces use a 1px border (border border-border) instead; only floating layers (popover, menu, dialog, toast) may use 'shadow-float'.",
      blur: "'{{token}}' is a blur filter. Use an opaque surface (bg-surface / bg-popover) instead of blurring what is behind it.",
      glow: "'{{token}}' is a glow effect. Porcelain has no glows: convey state with StatusGlyph / StatusBadge and the status tokens.",
      aurora:
        "'{{token}}' belongs to the removed aurora theme. Use a flat token surface (bg-surface) and neutral ink.",
      paletteColor:
        "'{{token}}' is a raw Tailwind palette colour. Use a semantic token instead: {{suggestion}}.",
      arbitraryColor:
        "'{{token}}' hard-codes a colour value. Use a semantic token class (text-ink, bg-surface, text-status-*-text, text-link) so light/dark themes and brand overrides apply.",
      roundedFull:
        "'{{token}}' makes a pill / circle. Porcelain uses 4px (rounded / rounded-md) for controls and 6px (rounded-lg) for cards; circles are for avatars only (mark them with an *Avatar* element or data-avatar). Use StatusGlyph for status dots.",
      stripe:
        "'{{token}}' is a left-border status stripe. Show status with a StatusGlyph / StatusBadge next to the text and keep the container's 1px border.",
      animation:
        "'{{token}}' is an infinite animation. Gate it behind the motion guard (e.g. `!isLowPower && \"{{token}}\"`), use a static indicator, or disable this line with a reason (`-- reason`) when the guard lives elsewhere.",
    },
    schema: [
      {
        type: "object",
        properties: {
          allowedClasses: { type: "array", items: { type: "string" } },
          allowedShadows: { type: "array", items: { type: "string" } },
          classHelpers: { type: "array", items: { type: "string" } },
          guardIdentifiers: { type: "array", items: { type: "string" } },
        },
        additionalProperties: false,
      },
    ],
  },

  create(context) {
    const options = context.options[0] ?? {};
    const classifyOptions = {
      allowedClasses: new Set(options.allowedClasses),
      allowedShadows: new Set(options.allowedShadows ?? DEFAULT_ALLOWED_SHADOWS),
    };
    const helpers = new Set(options.classHelpers ?? DEFAULT_CLASS_HELPERS);
    const guards = new Set(options.guardIdentifiers ?? DEFAULT_GUARD_IDENTIFIERS);

    /** Literal nodes already inspected (a literal can be reached twice). */
    const seen = new WeakSet();

    /**
     * @param {object} reportNode  Literal or TemplateElement to report on
     * @param {string} value       class string
     * @param {object} guardNode   node used for the guard climb
     */
    function inspect(reportNode, value, guardNode) {
      if (seen.has(reportNode)) return;
      seen.add(reportNode);
      for (const violation of classifyClassString(value, classifyOptions)) {
        if (violation.family === "animation" && isGuarded(guardNode, guards)) {
          continue;
        }
        if (violation.family === "roundedFull" && isAvatarContext(reportNode)) {
          continue;
        }
        context.report({
          node: reportNode,
          messageId: violation.family,
          data: {
            token: violation.token,
            suggestion: violation.suggestion ?? "",
          },
        });
      }
    }

    /**
     * Collect class strings from a value-position node.
     * @param {object | null | undefined} node
     */
    function collect(node) {
      if (!node) return;
      switch (node.type) {
        case "Literal": {
          if (typeof node.value === "string") inspect(node, node.value, node);
          return;
        }
        case "TemplateLiteral": {
          for (const quasi of node.quasis) {
            const raw = quasi.value.cooked ?? quasi.value.raw;
            if (typeof raw === "string") inspect(quasi, raw, node);
          }
          for (const expression of node.expressions) collect(expression);
          return;
        }
        case "JSXExpressionContainer": {
          collect(node.expression);
          return;
        }
        case "LogicalExpression": {
          collect(node.left);
          collect(node.right);
          return;
        }
        case "ConditionalExpression": {
          collect(node.consequent);
          collect(node.alternate);
          return;
        }
        case "ArrayExpression": {
          for (const element of node.elements) collect(element);
          return;
        }
        case "ObjectExpression": {
          for (const property of node.properties) {
            if (property.type !== "Property") continue;
            // clsx conditional form: string keys are class names.
            if (
              property.key.type === "Literal" &&
              typeof property.key.value === "string"
            ) {
              inspect(property.key, property.key.value, property.key);
            }
            collect(property.value);
          }
          return;
        }
        case "TSAsExpression":
        case "TSSatisfiesExpression":
        case "TSNonNullExpression": {
          collect(node.expression);
          return;
        }
        default: {
          // Calls (cn(...) inside className) are handled by the CallExpression
          // visitor; identifiers and other expressions carry no literal.
          return;
        }
      }
    }

    return {
      JSXAttribute(node) {
        const name =
          node.name?.type === "JSXIdentifier" ? node.name.name : undefined;
        if (name !== "className" && name !== "class") return;
        collect(node.value);
      },

      CallExpression(node) {
        const name = calleeName(node.callee);
        if (name === undefined || !helpers.has(name)) return;
        for (const argument of node.arguments) collect(argument);
      },

      VariableDeclarator(node) {
        if (node.id.type !== "Identifier") return;
        if (!CLASS_CONTAINER_NAME_REGEX.test(node.id.name)) return;
        collect(node.init);
      },

      Property(node) {
        if (node.parent?.type !== "ObjectExpression") return;
        const name = propertyKeyName(node.key);
        if (name === undefined || !CLASS_CONTAINER_NAME_REGEX.test(name)) {
          return;
        }
        collect(node.value);
      },
    };
  },
};

export default porcelainVisualRules;
