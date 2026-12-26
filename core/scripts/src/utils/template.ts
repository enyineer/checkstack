import Handlebars from "handlebars";
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  readdirSync,
  statSync,
} from "node:fs";
import path from "node:path";
import { PLUGIN_API_VERSION } from "@checkstack/common/host";
import type { PluginFamily } from "../scaffold/families";
import { familyLocalName, familySeeIt } from "../scaffold/families";
import { dependencyRange } from "../scaffold/dependency-ranges";

export interface TemplateData {
  pluginName: string;
  pluginBaseName: string;
  pluginNamePascal: string;
  pluginNameCamel: string;
  /**
   * The display name in sentence case ("Widget", "My widget"). The plugin's
   * `title` in `definePluginMetadata` and the label of its listed page.
   */
  pluginTitle: string;
  pluginDescription: string;
  pluginId: string;
  pluginType: string;
  currentYear: number;
  /**
   * npm scope for the *generated* packages, WITHOUT the leading `@`
   * (e.g. `acme`). Defaults to `checkstack` so the in-monorepo `create`
   * command renders byte-for-byte identical output to before. An empty
   * string means "publish the trio unscoped" (e.g. `widget-backend`),
   * which the {@link scopedPackageName} helper handles.
   */
  packageScope: string;
  /**
   * Full (scoped) package names of the siblings a backend plugin bundles
   * into its distributable (`checkstack.bundle`). Only siblings that exist
   * or are created in the same run are listed, so a lone backend never
   * claims a frontend it does not ship.
   */
  bundledPackages: string[];
  /**
   * Whether the backend has a `*-backend-api` contract package next to it
   * (generated in the same run or already present). Only meaningful for the
   * `backend` package type.
   */
  hasBackendApi: boolean;
  /**
   * How the plugin is laid out on disk. `packages` is the three-package form
   * (one package per part, the parts import each other by package name);
   * `single` is one package whose parts live in `src/common`, `src/backend`
   * and `src/frontend` and import each other relatively.
   */
  layout: PluginLayout;
  /** `layout === "single"`, for Handlebars conditionals (`{{#if singlePackage}}`). */
  singlePackage: boolean;
  /**
   * The `checkstack.engines` the generated packages declare (`^1.0.0`),
   * derived from the host version at scaffold time. Empty only for the
   * standalone root files, which carry no plugin manifest.
   */
  hostEngines: string;
  /**
   * The plugin API generation the generated packages are built against
   * (`checkstack.apiVersion`), taken from `PLUGIN_API_VERSION` of the host
   * contract so a template never carries a literal that could drift.
   */
  apiVersion: number;
  /** The `--family` the plugin starts from (`healthcheck-strategy`), absent for the plain layouts. */
  familyId?: string;
  /** Human label of the family (`Health-check strategy`). */
  familyLabel?: string;
  /**
   * The name after the family prefix (`acme` for `healthcheck-acme`): the id
   * the plugin contributes under its own plugin id. Equals the base name
   * outside a family.
   */
  localName: string;
  localNamePascal: string;
  localNameCamel: string;
  /** Sentence-case display name of the local name (`Acme`, `My service`). */
  localTitle: string;
  /** The family emits ONE backend package (no common, no frontend). */
  backendOnly: boolean;
  /** `package.json` `author`: the person the plugin belongs to. */
  author: string;
  /** `package.json` `license`: an SPDX id, or `UNLICENSED`. */
  license: string;
  /**
   * The package joins this repository, whose own guards ask for more than a
   * third-party plugin needs (a place in the welcome tour).
   */
  monorepo: boolean;
  /** `license` is `UNLICENSED`: the README says what that means. */
  unlicensed: boolean;
  /** Where the family's contribution shows in the dev server, and how to find it there. */
  seeItUrl?: string;
  seeItWhere?: string;
  /** `package.json` `repository` URL; absent when the author gave none. */
  repository?: string;
  /**
   * The first version. A plugin of its own repository is released as it is
   * scaffolded (`0.1.0`); a monorepo package gets there through the changeset
   * the generator writes.
   */
  version: string;
}

/**
 * Who a scaffolded plugin belongs to. An instance shows it in the install
 * dialog, where an operator decides whom to trust, so a standalone scaffold
 * must say it (there is no default to fall back to).
 */
export interface PluginOwnership {
  author: string;
  license: string;
  repository?: string;
}

/** What packages of this repository declare. */
export const MONOREPO_OWNERSHIP: PluginOwnership = {
  author: "Checkstack contributors",
  license: "Elastic-2.0",
};

export type PluginLayout = "packages" | "single";

/**
 * Build a published package name from a scope + bare name. With a scope:
 * `@acme/widget-backend`; without (empty scope): `widget-backend`.
 */
export function scopedPackageName({
  packageScope,
  name,
}: {
  packageScope: string;
  name: string;
}): string {
  return packageScope ? `@${packageScope}/${name}` : name;
}

/**
 * Register custom Handlebars helpers for common case transformations
 */
export function registerHelpers() {
  Handlebars.registerHelper("pascalCase", (value: string) => {
    return value
      .split("-")
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join("");
  });

  Handlebars.registerHelper("camelCase", (value: string) => {
    const pascal = value
      .split("-")
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join("");
    return pascal.charAt(0).toLowerCase() + pascal.slice(1);
  });

  Handlebars.registerHelper("kebabCase", (value: string) => {
    return value.toLowerCase().replaceAll(/\s+/g, "-");
  });

  Handlebars.registerHelper("year", () => {
    return new Date().getFullYear();
  });

  // `{{{json value}}}` -> compact JSON, for arrays/objects inside JSON templates.
  Handlebars.registerHelper("json", (value: unknown) =>
    JSON.stringify(value),
  );

  // `{{{range "react"}}}` -> the version of a third-party package a scaffold
  // declares (see scaffold/dependency-ranges.ts).
  Handlebars.registerHelper("range", (name: string) => dependencyRange({ name }));

  // `{{commonImport}}` -> how a backend/frontend file imports its plugin's
  // common part: the `<scope>/widget-common` package in the three-package form,
  // a relative path into `src/common` in a single package. `up=N` is the number
  // of extra directories between the file and its part root (`components/`).
  Handlebars.registerHelper(
    "commonImport",
    function (
      this: Pick<TemplateData, "layout" | "packageScope" | "pluginBaseName">,
      options: { hash: { up?: number } },
    ) {
      if (this.layout === "single") {
        return `${"../".repeat(1 + (options.hash.up ?? 0))}common`;
      }
      return scopedPackageName({
        packageScope: this.packageScope ?? "checkstack",
        name: `${this.pluginBaseName}-common`,
      });
    },
  );

  // `{{scoped "widget-common"}}` -> `@<packageScope>/widget-common`, or
  // just `widget-common` when packageScope is empty. The scope is read from
  // the template data root so callers don't repeat it at every use site.
  Handlebars.registerHelper(
    "scoped",
    function (this: { packageScope?: string }, name: string) {
      return scopedPackageName({
        packageScope: this.packageScope ?? "checkstack",
        name,
      });
    },
  );
}

/**
 * Process a single template file using Handlebars
 */
export function processTemplate(content: string, data: TemplateData): string {
  const template = Handlebars.compile(content);
  return template(data);
}

/**
 * Files whose real name npm and Bun leave out of every published package, so
 * the template carries them under another one. (`bunfig.toml` is left out too;
 * its template is a `.hbs` file and needs no entry here.)
 * `published-templates.test.ts` packs this package and compares.
 */
const RENAMED_FILES: Readonly<Record<string, string>> = {
  gitignore: ".gitignore",
};

/**
 * Recursively copy template directory and process .hbs files
 */
export function copyTemplate({
  templateDir,
  targetDir,
  data,
  only,
}: {
  templateDir: string;
  targetDir: string;
  data: TemplateData;
  /** Render just this file (relative to `templateDir`), directly into `targetDir`. */
  only?: string;
}): string[] {
  if (only !== undefined) {
    return copyTemplateItems({
      templateDir: path.dirname(path.join(templateDir, only)),
      items: [path.basename(only)],
      targetDir,
      data,
    });
  }
  return copyTemplateItems({
    templateDir,
    items: readdirSync(templateDir),
    targetDir,
    data,
  });
}

function copyTemplateItems({
  templateDir,
  items,
  targetDir,
  data,
}: {
  templateDir: string;
  items: readonly string[];
  targetDir: string;
  data: TemplateData;
}): string[] {
  const createdFiles: string[] = [];

  // Create target directory if it doesn't exist
  if (!statSync(targetDir, { throwIfNoEntry: false })) {
    mkdirSync(targetDir, { recursive: true });
  }

  for (const item of items) {
    const templatePath = path.join(templateDir, item);
    const stat = statSync(templatePath);

    if (stat.isDirectory()) {
      // Recursively copy directories
      const newTargetDir = path.join(targetDir, item);
      const subFiles = copyTemplate({
        templateDir: templatePath,
        targetDir: newTargetDir,
        data,
      });
      createdFiles.push(...subFiles);
    } else if (stat.isFile()) {
      // Process files
      const isTemplate = item.endsWith(".hbs");
      let targetFileName = isTemplate ? item.slice(0, -4) : item; // Remove .hbs extension

      // Process Handlebars patterns in filename
      if (targetFileName.includes("{{")) {
        targetFileName = processTemplate(targetFileName, data);
      }
      targetFileName = RENAMED_FILES[targetFileName] ?? targetFileName;

      const targetPath = path.join(targetDir, targetFileName);

      if (isTemplate) {
        // Process Handlebars template
        const content = readFileSync(templatePath, "utf8");
        const processed = processTemplate(content, data);
        // A file that is not for this scaffold renders to nothing.
        if (processed.trim() === "") continue;
        writeFileSync(targetPath, processed, "utf8");
      } else {
        // Copy non-template files as-is
        const content = readFileSync(templatePath);
        writeFileSync(targetPath, content);
      }

      createdFiles.push(targetPath);
    }
  }

  return createdFiles;
}

/** A name as people read it, in sentence case: `my-service` -> `My service`. */
export function titleOf({ name }: { name: string }): string {
  const words = name.replaceAll("-", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Prepare template data from user inputs
 */
export function prepareTemplateData({
  baseName,
  pluginType,
  description,
  packageScope = "checkstack",
  bundledTypes = [],
  layout = "packages",
  hostEngines = "",
  family,
  ownership,
  version = "0.0.1",
}: {
  /** Who the plugin belongs to; omitted for a package of this repository. */
  ownership?: PluginOwnership;
  /** The first version (see {@link TemplateData.version}). */
  version?: string;
  /** The `checkstack.engines` range to emit (see {@link TemplateData.hostEngines}). */
  hostEngines?: string;
  /** The plugin family the packages start from (see `scaffold/families.ts`). */
  family?: PluginFamily;
  baseName: string;
  pluginType: string;
  description: string;
  /** `single` renders the one-package layout (default `packages`). */
  layout?: PluginLayout;
  /**
   * Sibling package types (`common`, `frontend`) bundled with this package
   * in its distributable. Only meaningful for the `backend` type.
   */
  bundledTypes?: readonly string[];
  /**
   * npm scope (without `@`) for the generated packages. Defaults to
   * `checkstack` (the monorepo scope); pass `""` for an unscoped trio.
   */
  packageScope?: string;
}): TemplateData {
  const owner = ownership ?? MONOREPO_OWNERSHIP;
  // A single package is named after the plugin itself (`@acme/widget`), not
  // after one of its parts.
  const pluginName =
    layout === "single" ? baseName : `${baseName}-${pluginType}`;
  const pluginNamePascal = baseName
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join("");

  const pluginNameCamel =
    pluginNamePascal.charAt(0).toLowerCase() + pluginNamePascal.slice(1);

  const pluginTitle = titleOf({ name: baseName });

  const local = family ? familyLocalName({ family, baseName }) : baseName;
  const localPascal = local
    .split("-")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join("");
  const localTitle = titleOf({ name: local });

  return {
    apiVersion: PLUGIN_API_VERSION,
    ...(family
      ? {
          familyId: family.id,
          familyLabel: family.label,
          seeItUrl: `<${familySeeIt({ family, title: localTitle }).url}>`,
          seeItWhere: familySeeIt({ family, title: localTitle }).where,
        }
      : {}),
    localName: local,
    localNamePascal: localPascal,
    localNameCamel: localPascal.charAt(0).toLowerCase() + localPascal.slice(1),
    localTitle,
    backendOnly: family
      ? family.packageTypes.length === 1 && family.packageTypes[0] === "backend"
      : false,
    pluginName,
    pluginBaseName: baseName,
    pluginNamePascal,
    pluginNameCamel,
    pluginTitle,
    pluginDescription: description,
    monorepo: ownership === undefined,
    author: owner.author,
    license: owner.license,
    unlicensed: owner.license === "UNLICENSED",
    ...(owner.repository ? { repository: owner.repository } : {}),
    version,
    pluginId: pluginName,
    pluginType,
    layout,
    singlePackage: layout === "single",
    hostEngines,
    currentYear: new Date().getFullYear(),
    packageScope,
    hasBackendApi: bundledTypes.includes("backend-api"),
    bundledPackages: bundledTypes.map((type) =>
      scopedPackageName({ packageScope, name: `${baseName}-${type}` }),
    ),
  };
}
