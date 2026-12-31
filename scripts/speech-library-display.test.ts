import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dir, "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const FILES = [
  "core/voice-frontend/src/components/SpeechLibrarySection.tsx",
  "core/voice-frontend/src/components/SpeechRequirementStep.tsx",
];

describe("speech library display guards", () => {
  it("never clamps a size up to 1 MB: sizes go through the shared formatBytes", () => {
    for (const file of FILES) {
      const source = read(file);
      expect(source).not.toMatch(/Math\.max\(1,[^)]*(\/|MB)/);
      expect(source).not.toMatch(/\bmegabytes\s*=/);
      expect(source).not.toMatch(/\$\{[^}]*(ramMb|diskMb)[^}]*\}\s*MB/);
      expect(source).not.toMatch(/ramMb\s*\/\s*1000/);
    }
  });

  it("never shows a provider id: the badge uses the provider's display name", () => {
    for (const file of FILES) {
      const source = read(file);
      expect(source).not.toContain("providerLabelOf");
      expect(source).not.toMatch(/indexOf\("\."\)/);
    }
  });

  it("joins no list with dashes", () => {
    const source = read(FILES[0]!);
    expect(source).not.toContain('.join(" - ")');
  });

  it("asks for a stored secret with the picker, not a typed secret name, and keeps jargon out of the intro", () => {
    const source = read(FILES[0]!);
    expect(source).not.toContain("name of a secret");
    expect(source).toContain("SecretPicker");
    expect(source).not.toMatch(/pinned SHA-256|checksum-verified/);
  });

  // Each of these sections has its own address, and one of them stands inside
  // another page, so "the step above" or "below" points at nothing (GH-40).
  it("points to another place by its name, never as above or below", () => {
    const files = [...FILES, "ProviderSection", "TestCallPanel", "PronunciationsSection", "AssistantSection", "CallFlowsSection"].map(
      (file) => (file.includes("/") ? file : `core/voice-frontend/src/components/${file}.tsx`),
    );
    for (const file of files) {
      const text = read(file)
        .replaceAll(/\/\*[\s\S]*?\*\//g, "")
        .replaceAll(/^\s*\/\/.*$/gm, "");
      expect({ file, found: text.match(/\b(above|below|Step \d+:)/)?.[0] }).toEqual({
        file,
        found: undefined,
      });
      expect(text).not.toMatch(/href="#/);
    }
  });
});
