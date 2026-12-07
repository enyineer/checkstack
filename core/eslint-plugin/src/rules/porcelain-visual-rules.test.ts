import { describe, expect, it } from "bun:test";
import { Linter, RuleTester } from "eslint";

import plugin from "../index.mjs";
import { porcelainVisualRules } from "./porcelain-visual-rules.mjs";

// Drive ESLint's RuleTester through bun:test so each case is a normal test.
RuleTester.describe = (text, fn) => describe(text, fn);
RuleTester.it = (text, fn) => it(text, fn);
RuleTester.itOnly = (text, fn) => it(text, fn);

const ruleTester = new RuleTester({
  languageOptions: {
    ecmaVersion: 2022,
    sourceType: "module",
    parserOptions: { ecmaFeatures: { jsx: true } },
  },
});

ruleTester.run("porcelain-visual-rules", porcelainVisualRules, {
  valid: [
    // Token classes only.
    `const x = <div className="flex gap-2 rounded-lg border border-border bg-surface text-ink" />;`,
    // Floating layer token.
    `const x = <div className="shadow-float bg-popover" />;`,
    // Non-class strings are never inspected.
    `const label = "bg-violet-500 shadow-lg";`,
    `const style = { color: "#7c3aed", background: "white" };`,
    `input.addEventListener("blur", onBlur);`,
    `const x = <div title="rounded-full shadow-lg" />;`,
    // Helper that is not a class helper.
    `const x = format("bg-gradient-to-r");`,
    // Animations behind the motion guard.
    `const x = <div className={cn("size-4", !isLowPower && "animate-spin")} />;`,
    `const x = <div className={isLowPower ? "" : "animate-pulse"} />;`,
    `const x = <div className={reduceMotion ? "opacity-50" : "animate-ping"} />;`,
    `const x = <div className={cn({ "animate-spin": !isLowPower })} />;`,
    `const x = <div className={\`\${!perf.isLowPower && "animate-bounce"}\`} />;`,
    `const x = <div className={cn(!performance.isLowPower && "animate-spin")} />;`,
    // Avatars may be round.
    `const x = <Avatar className="rounded-full size-8" />;`,
    `const x = <UserAvatarImage className={cn("rounded-full")} />;`,
    `const x = <span data-avatar className="rounded-full" />;`,
    `const x = <span data-shape="avatar" className="rounded-full" />;`,
    `function UserAvatar() { return <span className="rounded-full" />; }`,
    `const avatarClassName = "rounded-full";`,
    // Options.
    {
      code: `const x = <div className="shadow-lg" />;`,
      options: [{ allowedShadows: ["shadow-lg"] }],
    },
    {
      code: `const x = <div className="rounded-full" />;`,
      options: [{ allowedClasses: ["rounded-full"] }],
    },
    {
      code: `const x = <div className={cn(motionOff ? "" : "animate-spin")} />;`,
      options: [{ guardIdentifiers: ["motionOff"] }],
    },
    {
      code: `const x = myCn("bg-violet-500");`,
    },
    // Arbitrary values that reference a CSS variable are tokens.
    `const x = <div className="bg-[hsl(var(--surface))]" />;`,
  ],
  invalid: [
    {
      code: `const x = <div className="bg-gradient-to-r from-violet-500 to-fuchsia-500" />;`,
      errors: [
        { messageId: "gradient", data: { token: "bg-gradient-to-r" } },
        { messageId: "gradient", data: { token: "from-violet-500" } },
        { messageId: "gradient", data: { token: "to-fuchsia-500" } },
      ],
    },
    {
      code: `const x = <div className="rounded-lg border shadow-sm" />;`,
      errors: [{ messageId: "shadow", data: { token: "shadow-sm" } }],
    },
    {
      code: `const x = <div className="shadow-[0_10px_30px_-14px_rgba(0,0,0,0.5)]" />;`,
      errors: [{ messageId: "shadow" }],
    },
    {
      code: `const x = <div className="backdrop-blur-sm bg-card/80" />;`,
      errors: [{ messageId: "blur", data: { token: "backdrop-blur-sm" } }],
    },
    {
      code: `const x = <div className="blur-3xl aurora-blob" />;`,
      errors: [{ messageId: "blur" }, { messageId: "aurora" }],
    },
    {
      code: `const x = <div className="shadow-glow" />;`,
      errors: [{ messageId: "glow" }],
    },
    {
      code: `const x = <span className="text-violet-500 dark:bg-blue-950/40" />;`,
      errors: [
        { messageId: "paletteColor" },
        { messageId: "paletteColor" },
      ],
    },
    {
      code: `const x = <span className="bg-[#7c3aed]" />;`,
      errors: [{ messageId: "arbitraryColor" }],
    },
    {
      code: `const x = <span className="size-2 rounded-full bg-status-up" />;`,
      errors: [{ messageId: "roundedFull", data: { token: "rounded-full" } }],
    },
    {
      code: `const x = <div className="border-l-4 border-status-down" />;`,
      errors: [{ messageId: "stripe", data: { token: "border-l-4" } }],
    },
    {
      code: `const x = <div className="animate-spin" />;`,
      errors: [{ messageId: "animation", data: { token: "animate-spin" } }],
    },
    // A guard on the wrong side does not count.
    {
      code: `const x = <div className={cn("animate-pulse" || isLowPower)} />;`,
      errors: [{ messageId: "animation" }],
    },
    // Template literal quasis and interpolated branches.
    {
      code: `const x = <div className={\`flex shadow-md \${open ? "bg-violet-100" : ""}\`} />;`,
      errors: [{ messageId: "shadow" }, { messageId: "paletteColor" }],
    },
    // Class helpers: cn / clsx / cva / twMerge, including member calls.
    {
      code: `const x = cn("p-2", active && "shadow-lg", { "rounded-full": round });`,
      errors: [{ messageId: "shadow" }, { messageId: "roundedFull" }],
    },
    {
      code: `const x = utils.clsx(["backdrop-blur", "bg-surface"]);`,
      errors: [{ messageId: "blur" }],
    },
    {
      code: `const button = cva("rounded-md", { variants: { tone: { brand: "bg-violet-600 text-white" } } });`,
      errors: [
        { messageId: "paletteColor" },
        { messageId: "paletteColor" },
      ],
    },
    // cn() inside className is reported once, not twice.
    {
      code: `const x = <div className={cn("shadow-xl")} />;`,
      errors: [{ messageId: "shadow" }],
    },
    // Style maps and className variables / properties.
    {
      code: `const pillToneStyles = { ok: { accent: "border-l-2 border-emerald-500" } };`,
      errors: [{ messageId: "stripe" }, { messageId: "paletteColor" }],
    },
    {
      code: `const headerClassName = "bg-gradient-to-b";`,
      errors: [{ messageId: "gradient" }],
    },
    {
      code: `const NEUTRAL_CHIP = "inline-flex rounded-full bg-surface-inset";`,
      errors: [{ messageId: "roundedFull" }],
    },
    {
      code: `const CHIP_CLASS = "shadow-sm"; const sizeClasses = { sm: "blur-sm" };`,
      errors: [{ messageId: "shadow" }, { messageId: "blur" }],
    },
    {
      code: `render({ className: "shadow-2xl" });`,
      errors: [{ messageId: "shadow" }],
    },
    {
      code: `const x = { className: "text-blue-500" } as const;`,
      languageOptions: {
        parser: (await import("typescript-eslint")).parser,
      },
      errors: [{ messageId: "paletteColor" }],
    },
    // rounded-full outside an avatar context.
    {
      code: `function StatusDot() { return <span className="rounded-full" />; }`,
      errors: [{ messageId: "roundedFull" }],
    },
  ],
});

describe("messages", () => {
  it("names the replacement token in the palette message", () => {
    const linter = new Linter({ configType: "flat" });
    const messages = linter.verify(
      `const x = <div className="text-red-500 shadow-lg" />;`,
      {
        languageOptions: {
          parserOptions: { ecmaFeatures: { jsx: true } },
        },
        plugins: { checkstack: plugin },
        rules: { "checkstack/porcelain-visual-rules": "error" },
      },
    );
    expect(messages).toHaveLength(2);
    expect(messages[0]?.message).toContain("status-down");
    expect(messages[1]?.message).toContain("shadow-float");
  });

  it("honours an eslint-disable comment with a reason", () => {
    const linter = new Linter({ configType: "flat" });
    const messages = linter.verify(
      `// eslint-disable-next-line checkstack/porcelain-visual-rules -- spinner hidden when isLowPower upstream
const x = <div className="animate-spin" />;`,
      {
        languageOptions: {
          parserOptions: { ecmaFeatures: { jsx: true } },
        },
        plugins: { checkstack: plugin },
        rules: { "checkstack/porcelain-visual-rules": "error" },
      },
    );
    expect(messages).toEqual([]);
  });
});

describe("plugin", () => {
  it("exposes meta, the rule and a recommended flat config", () => {
    expect(plugin.meta.name).toBe("@checkstack/eslint-plugin");
    expect(typeof plugin.meta.version).toBe("string");
    expect(plugin.rules["porcelain-visual-rules"]).toBe(porcelainVisualRules);
    expect(plugin.configs.recommended.rules).toEqual({
      "checkstack/porcelain-visual-rules": "error",
    });
    expect(plugin.configs.recommended.plugins.checkstack).toBe(plugin);
  });
});
