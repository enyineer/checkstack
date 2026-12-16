import Handlebars from "handlebars";
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  readdirSync,
  statSync,
} from "node:fs";
import path from "node:path";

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
}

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
 * Recursively copy template directory and process .hbs files
 */
export function copyTemplate({
  templateDir,
  targetDir,
  data,
}: {
  templateDir: string;
  targetDir: string;
  data: TemplateData;
}): string[] {
  const createdFiles: string[] = [];

  // Create target directory if it doesn't exist
  if (!statSync(targetDir, { throwIfNoEntry: false })) {
    mkdirSync(targetDir, { recursive: true });
  }

  // Read all items in template directory
  const items = readdirSync(templateDir);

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

      const targetPath = path.join(targetDir, targetFileName);

      if (isTemplate) {
        // Process Handlebars template
        const content = readFileSync(templatePath, "utf8");
        const processed = processTemplate(content, data);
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
}: {
  /** The `checkstack.engines` range to emit (see {@link TemplateData.hostEngines}). */
  hostEngines?: string;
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

  const pluginTitle = baseName
    .split("-")
    .map((word, index) => (index === 0 ? word.charAt(0).toUpperCase() + word.slice(1) : word))
    .join(" ");

  return {
    pluginName,
    pluginBaseName: baseName,
    pluginNamePascal,
    pluginNameCamel,
    pluginTitle,
    pluginDescription: description,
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
