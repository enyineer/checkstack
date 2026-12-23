import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";

/**
 * Guard for the open call-flow node type registry (extensibility audit): the
 * machinery that compiles, validates, previews, interprets and EDITS a call flow
 * knows no node type by name. What a node type is and does comes from the node
 * type itself (the `flowNodeTypeExtensionPoint` registry on the backend, the
 * `listFlowNodeTypes` catalog and `FlowNodeEditorSlot` in the editor). A
 * `switch (node.type)` or `node.type === "voice.say"` in that machinery is a
 * hand-written table a plugin's node type can never join.
 *
 * The built-in node types (`voice.say`, ...) are named in exactly the places
 * that DEFINE them: their schemas and port data in voice-common, their
 * executors in voice-backend/src/flow-nodes, their editors in
 * voice-frontend/src/flow-editor/builtin-editors.tsx, and the default flow.
 */
const ROOT = path.join(import.meta.dir, "..");

const GENERIC: Array<{ dir: string; except?: readonly string[] }> = [
  { dir: "core/voice-backend-api/src" },
  { dir: "core/voice-backend/src", except: ["flow-nodes/"] },
  {
    dir: "core/voice-frontend/src",
    except: ["flow-editor/builtin-editors.tsx", "flow-editor/test-support.tsx"],
  },
  { dir: "plugins/voice-sip-backend/src" },
  { dir: "plugins/voice-twilio-backend/src" },
  {
    dir: "core/voice-common/src",
    // Where the built-in types are defined and exported by name, and the default
    // flow built from them.
    except: ["voice-nodes.ts", "index.ts", "default-flow.ts", "test-fixtures.ts"],
  },
];

const BUILT_IN_NAMES =
  /VOICE_NODE_TYPES|["'`]voice\.(?:say|keypress|listen|pause|action|hangup)["'`]/;
// `switch (node.type)` and `step.type === "listen"`; a `switch (command.type)` over the provider's commands is not a node kind.
const KIND_SWITCH =
  /switch\s*\(\s*\w*(?:node|step)\w*\.type\s*\)|\b(?:node|step)\w*\??\.type\s*(?:===|!==)\s*["'`](?:say|keypress|listen|pause|action|hangup)["'`]/;

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".tsbuild") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(full));
    else if (
      /\.tsx?$/.test(entry.name) &&
      !/\.(test|it\.test)\.tsx?$/.test(entry.name) &&
      !entry.name.endsWith(".d.ts")
    ) {
      out.push(full);
    }
  }
  return out;
}

function stripComments(source: string): string {
  return source
    .replaceAll(/\/\*[\s\S]*?\*\//g, (match) => match.replaceAll(/[^\n]/g, " "))
    .replaceAll(/(^|[^:])\/\/[^\n]*/g, (_match, prefix: string) => prefix);
}

describe("flow node types are open", () => {
  const offenders: string[] = [];
  for (const { dir, except = [] } of GENERIC) {
    for (const file of sourceFiles(path.join(ROOT, dir))) {
      const relative = path.relative(path.join(ROOT, dir), file);
      if (except.some((skip) => relative.startsWith(skip))) continue;
      stripComments(fs.readFileSync(file, "utf8"))
        .split("\n")
        .forEach((line, index) => {
          if (BUILT_IN_NAMES.test(line) || KIND_SWITCH.test(line)) {
            offenders.push(
              `${path.relative(ROOT, file)}:${index + 1}: ${line.trim()}`,
            );
          }
        });
    }
  }

  it("the generic flow machinery names no node type and switches on no node kind", () => {
    expect(offenders).toEqual([]);
  });

  it("the extension point is backed by an owned registry named after it", () => {
    const point = fs.readFileSync(
      path.join(ROOT, "core/voice-backend-api/src/flow-node.ts"),
      "utf8",
    );
    const registry = fs.readFileSync(
      path.join(ROOT, "core/voice-backend/src/flow-nodes/registry.ts"),
      "utf8",
    );
    const id =
      /flowNodeTypeExtensionPoint\s*=\s*createExtensionPoint<[^>]+>\(\{\s*plugin: pluginMetadata,\s*id:\s*"([^"]+)"/.exec(
        point,
      )?.[1];
    expect(id).toBe("flowNodeType");
    expect(registry).toContain(`name: "voice.${id}"`);
    expect(registry).toContain('idMode: "prefix"');
  });

  it("the built-in node types register through the same function a plugin's do", () => {
    const registry = fs.readFileSync(
      path.join(ROOT, "core/voice-backend/src/flow-nodes/registry.ts"),
      "utf8",
    );
    const index = fs.readFileSync(
      path.join(ROOT, "core/voice-backend/src/index.ts"),
      "utf8",
    );
    expect(registry).toMatch(
      /registerBuiltInFlowNodeTypes[\s\S]*flowNodeTypeExtensionFor\(/,
    );
    expect(index).toMatch(
      /ref:\s*flowNodeTypeExtensionPoint[\s\S]*flowNodeTypeExtensionFor\(/,
    );
  });
});
