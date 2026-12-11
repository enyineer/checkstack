/**
 * Settings-form audit (critic-3 guard 3): every `defineSettings` has a frontend
 * page that renders it through `SettingsForm` (or `SchemaForm`), so its fields,
 * labels, durations, enum labels and bounds come from the ONE schema the
 * backend stores and the AI tools validate. A hand-rolled settings UI (raw
 * number inputs, a custom toggle row) drifts from that schema.
 *
 * Pure: the test feeds it source text; it reads no files.
 */

/** A `defineSettings` declaration, keyed by its package and binding name. */
export interface SettingsDeclaration {
  /** `<package name>#<binding>`, e.g. `@checkstack/queue-common#queueLagThresholds`. */
  key: string;
  /** Repo-relative file it is declared in. */
  file: string;
}

/** Remove comments so an `@example` in a doc comment does not count. */
export function stripComments(source: string): string {
  return source
    .replaceAll(/\/\*[\s\S]*?\*\//g, (match) => match.replaceAll(/[^\n]/g, " "))
    .replaceAll(/(^|[^:"'`])\/\/[^\n]*/g, (_match, prefix: string) => prefix);
}

/** The bindings a source file declares with `defineSettings(...)`. */
export function findSettingsDeclarations({ source }: { source: string }): string[] {
  const names: string[] = [];
  for (const match of stripComments(source).matchAll(
    /\bconst\s+([A-Za-z_$][\w$]*)\s*=\s*defineSettings\s*[(<]/g,
  )) {
    names.push(match[1]);
  }
  return names;
}

/** `local name -> { source, imported name }` of a file's named imports. */
function namedImports(source: string): Map<string, { from: string; imported: string }> {
  const out = new Map<string, { from: string; imported: string }>();
  for (const match of source.matchAll(
    /import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*["']([^"']+)["']/g,
  )) {
    const from = match[2];
    for (const raw of match[1].split(",")) {
      const spec = raw.trim().replace(/^type\s+/, "");
      if (spec === "") continue;
      const [imported, local] = spec.replaceAll(/\s+/g, " ").split(" as ").map((part) => part.trim());
      out.set(local ?? imported, { from, imported });
    }
  }
  return out;
}

/** The text of each `<Tag ... />` element (up to its self-closing end). */
function elements({ source, tag }: { source: string; tag: string }): string[] {
  const out: string[] = [];
  const pattern = new RegExp(String.raw`<${tag}\b`, "g");
  for (const match of source.matchAll(pattern)) {
    const start = match.index;
    const end = source.indexOf("/>", start);
    out.push(source.slice(start, end === -1 ? undefined : end));
  }
  return out;
}

/**
 * The settings a frontend file renders, as `<import source>#<imported name>`
 * keys: the `settings={x}` of each `<SettingsForm>` and every identifier in
 * the `form={...}` of each `<SchemaForm>`, resolved through the file's
 * imports. A binding that is not imported is keyed by `local#<name>`.
 */
export function findRenderedSettings({ source }: { source: string }): string[] {
  const code = stripComments(source);
  const imports = namedImports(code);
  const identifiers: string[] = [];
  for (const element of elements({ source: code, tag: "SettingsForm" })) {
    const match = /\bsettings=\{\s*([A-Za-z_$][\w$]*)\s*\}/.exec(element);
    if (match) identifiers.push(match[1]);
  }
  for (const element of elements({ source: code, tag: "SchemaForm" })) {
    const match = /\bform=\{([^}]*)\}/.exec(element);
    if (!match) continue;
    for (const id of match[1].matchAll(/[A-Za-z_$][\w$]*/g)) identifiers.push(id[0]);
  }
  return identifiers.map((name) => {
    const imported = imports.get(name);
    return imported ? `${imported.from}#${imported.imported}` : `local#${name}`;
  });
}

/** The literal `id="field-..."` deep-link anchors a frontend file renders. */
export function findFieldAnchors({ source }: { source: string }): string[] {
  return [...stripComments(source).matchAll(/\bid=["{]`?["']?field-([\w.-]+)["'`]/g)].map(
    (match) => match[1],
  );
}

/** `retention-days` -> `retentionDays`. */
function camelCase(id: string): string {
  return id.replaceAll(/-([a-z0-9])/g, (_match, char: string) => char.toUpperCase());
}

/**
 * A settings descriptor field (`#field-<id>` deep link) that names a field of
 * a `SettingsForm` in kebab case (`retention-days`) while the form renders it
 * as `field-retentionDays`: the search result opens the page but scrolls
 * nowhere. Fine when a page renders the kebab anchor itself.
 */
export function auditFieldAnchors({
  fields,
  anchors,
  formKeys,
}: {
  fields: ReadonlyArray<{ where: string; id: string }>;
  anchors: ReadonlySet<string>;
  formKeys: ReadonlySet<string>;
}): SettingsFormFinding[] {
  const findings: SettingsFormFinding[] = [];
  for (const { where, id } of fields) {
    const camel = camelCase(id);
    if (camel === id || anchors.has(id) || !formKeys.has(camel)) continue;
    findings.push({
      key: `${where}#${id}`,
      message: `${where}: field "${id}" deep-links to #field-${id}, but the SettingsForm renders it as #field-${camel}; use the id "${camel}"`,
    });
  }
  return findings;
}

export interface SettingsFormFinding {
  key: string;
  message: string;
}

/**
 * Compare declarations with what frontends render. Strict, no baseline: a
 * declaration is either rendered or allowlisted WITH a reason (a settings
 * object that has no UI by design). An allowlist entry that no longer matches
 * a declaration, or whose declaration is now rendered, is reported so the
 * list cannot rot.
 */
export function auditSettingsForms({
  declarations,
  rendered,
  allowlist,
}: {
  declarations: readonly SettingsDeclaration[];
  rendered: ReadonlySet<string>;
  allowlist: Readonly<Record<string, string>>;
}): SettingsFormFinding[] {
  const findings: SettingsFormFinding[] = [];
  const declared = new Set(declarations.map((declaration) => declaration.key));
  for (const { key, file } of declarations) {
    const reason = allowlist[key];
    if (rendered.has(key)) {
      if (reason !== undefined) {
        findings.push({
          key,
          message: `${key} is rendered by a SettingsForm now; remove its allowlist entry`,
        });
      }
      continue;
    }
    if (reason === undefined) {
      findings.push({
        key,
        message: `${key} (${file}) has no page rendering it through <SettingsForm settings={...}> or <SchemaForm>. Render it from its schema (add field.* hints in the owning *-common), or allowlist it with the reason it has no UI by design`,
      });
    } else if (reason.trim().length < 20) {
      findings.push({ key, message: `${key}: the allowlist reason must explain why it has no UI` });
    }
  }
  for (const key of Object.keys(allowlist)) {
    if (!declared.has(key)) {
      findings.push({ key, message: `${key} is allowlisted but no longer declared; remove the entry` });
    }
  }
  return findings;
}
