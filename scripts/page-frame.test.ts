/**
 * Guards of the page frame: the rules every page follows so that a reader finds
 * the name, the status, the way back and the main button in the same place.
 * Each rule stands for a fault that was on many pages at once. A list of
 * exceptions names files, never counts, and an entry that no longer applies
 * fails too, so a list can only get shorter.
 */
import { describe, expect, it } from "bun:test";
import { Glob } from "bun";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { resolvePluginRoutes } from "../core/frontend-api/src/index.ts";
import { resolveAppRoute } from "../core/frontend-api/src/plugin-registry.ts";
import { resolveText } from "../core/common/src/index.ts";
import { loadFrontendPlugins } from "./lib/load-frontend-plugins.ts";

const FRONTENDS = [
  "core/*-frontend/src/**/*.{ts,tsx}",
  "plugins/*-frontend/src/**/*.{ts,tsx}",
  "core/ui/src/**/*.{ts,tsx}",
  "core/frontend/src/**/*.{ts,tsx}",
];

interface Source {
  file: string;
  text: string;
  tree: ts.SourceFile;
}

const sources: Source[] = FRONTENDS.flatMap((glob) => [
  ...new Glob(glob).scanSync("."),
])
  .filter((file) => !/\.(test|stories)\.|\.d\.ts$|\/generated\//.test(file))
  .toSorted()
  .map((file) => {
    const text = readFileSync(file, "utf8");
    return {
      file,
      text,
      tree: ts.createSourceFile(
        file,
        text,
        ts.ScriptTarget.Latest,
        true,
        file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
      ),
    };
  });

function visit(node: ts.Node, onNode: (node: ts.Node) => void): void {
  onNode(node);
  ts.forEachChild(node, (child) => visit(child, onNode));
}

function place({ source, node }: { source: Source; node: ts.Node }): string {
  const { line } = source.tree.getLineAndCharacterOfPosition(node.getStart());
  return `${source.file}:${line + 1}`;
}

type JsxOpening = ts.JsxOpeningElement | ts.JsxSelfClosingElement;

function opening(node: ts.Node): JsxOpening | undefined {
  if (ts.isJsxElement(node)) return node.openingElement;
  return ts.isJsxSelfClosingElement(node) ? node : undefined;
}

function tagName(node: ts.Node): string | undefined {
  return opening(node)?.tagName.getText();
}

function hasAttribute({ node, name }: { node: ts.Node; name: string }): boolean {
  return (
    opening(node)?.attributes.properties.some(
      (attribute) => ts.isJsxAttribute(attribute) && attribute.name.getText() === name,
    ) ?? false
  );
}

const { plugins } = await loadFrontendPlugins();
const routes = plugins.flatMap((plugin) =>
  resolvePluginRoutes({ plugin, plugins }).map((route) => resolveAppRoute(route)),
);

describe("the name of the object is in the breadcrumb (GH-59)", () => {
  /** Detail routes whose object has no name of its own. */
  const NO_NAME: Readonly<Record<string, string>> = {
    "automation.runDetail": "A run has no name; the crumb above it names the automation.",
    "healthcheck.historyRun": "A run has no name; the crumbs above it name the check.",
  };
  /** The parameter is a section, a tab or a kind of the same page, not an object. */
  const SAME_PAGE = new Set([":section", ":tab", ":kind"]);

  const labeled = new Set<string>();
  for (const { text } of sources) {
    for (const [, id, key] of text.matchAll(
      /routeId:\s*(?:"([\w.-]+)"|\w+\.routes\.(\w+)\.id)/g,
    )) {
      labeled.add(id ?? `*.${key}`);
    }
  }
  const detail = routes.filter((route) => {
    const last = route.fullPath.split("/").at(-1) ?? "";
    return route.chrome === "app" && last.startsWith(":") && !SAME_PAGE.has(last);
  });

  it("covers the detail pages", () => {
    expect(detail.length).toBeGreaterThan(20);
  });

  it("every detail page reports its name with useBreadcrumbLabel", () => {
    const missing = detail
      .map((route) => route.id)
      .filter((id) => {
        const key = id.slice(id.indexOf(".") + 1);
        // The automation pages share one hook that labels all their routes.
        return !labeled.has(id) && !labeled.has(`*.${key}`) && !(id in NO_NAME);
      });
    expect(missing).toEqual([]);
  });

  it("lists no exception that is not a detail page", () => {
    const ids = new Set(detail.map((route) => route.id));
    expect(Object.keys(NO_NAME).filter((id) => !ids.has(id))).toEqual([]);
  });
});

describe("two pages never share a name (DEF-77)", () => {
  it("every page of the menu has its own label", () => {
    const byLabel = Map.groupBy(
      routes.flatMap((route) =>
        // Only pages a reader opens on their own: a detail or an edit page
        // reads together with the page above it.
        route.ia && "parent" in route.ia && !route.fullPath.includes("/:")
          ? [{ path: route.fullPath, label: resolveText(route.ia.label) }]
          : [],
      ),
      (page) => page.label,
    );
    const twice = [...byLabel]
      .filter(([, sharing]) => sharing.length > 1)
      .map(([label, sharing]) => `${label}: ${sharing.map((page) => page.path).join(", ")}`);
    expect(twice).toEqual([]);
  });
});

describe("where to go is a link, not a text (GH-31)", () => {
  /** Files that still write the way as text, with the batch that changes them. */
  const REMAINING: Readonly<Record<string, string>> = {
    "core/auth-frontend/src/components/ConnectAiAgentCard.tsx": "W2-O",
    "core/auth-frontend/src/components/link-by-code.logic.ts": "W2-O",
    "core/auth-frontend/src/components/sign-in-methods.logic.ts": "W2-O",
    "core/notification-frontend/src/components/deliveryChannels.logic.ts": "W2-K",
    "core/telemetry-frontend/src/pages/signals/SignalsPage.tsx": "W2-G",
    "core/voice-frontend/src/builder.logic.ts": "W2-N",
    "core/voice-frontend/src/components/SpeechLibrarySection.tsx": "W2-N",
    "core/voice-frontend/src/components/TestCallPanel.tsx": "W2-N",
  };
  const ALLOWED: Readonly<Record<string, string>> = {
    "core/triage-frontend/src/pages/PublicWallPage.tsx":
      "The reader of a wall link is not signed in, so there is no page to link to.",
  };
  const WAY = /\bSettings(?:,| >) (?:then )?["A-Z]/;

  const hits = new Map<string, string>();
  for (const source of sources) {
    visit(source.tree, (node) => {
      const text =
        ts.isStringLiteralLike(node) || ts.isJsxText(node) || ts.isTemplateHead(node) ||
        ts.isTemplateMiddle(node) || ts.isTemplateTail(node)
          ? node.text.replaceAll(/\s+/g, " ")
          : "";
      if (WAY.test(text)) hits.set(source.file, `${place({ source, node })} ${text.trim()}`);
    });
  }

  it("uses SettingsLink in every page", () => {
    const fresh = [...hits]
      .filter(([file]) => !(file in REMAINING) && !(file in ALLOWED))
      .map(([, hit]) => hit);
    expect(fresh).toEqual([]);
  });

  it("lists no file that is already fixed", () => {
    const listed = [...Object.keys(REMAINING), ...Object.keys(ALLOWED)];
    expect(listed.filter((file) => !hits.has(file))).toEqual([]);
  });
});

describe("the create button has one place (X-3)", () => {
  /** Files with a create button elsewhere, with the batch that moves it. */
  const REMAINING: Readonly<Record<string, string>> = {
    "core/auth-frontend/src/components/ApplicationsTab.tsx": "W2-O",
    "core/auth-frontend/src/components/RolesTab.tsx": "W2-O",
    "core/auth-frontend/src/components/TeamsTab.tsx": "W2-O",
    "core/auth-frontend/src/components/UsersTab.tsx": "W2-O",
    "core/catalog-frontend/src/components/manage/EnvironmentsTab.tsx": "W2-B",
    "core/catalog-frontend/src/components/manage/GroupsTab.tsx": "W2-B",
    "core/gitops-frontend/src/components/ProviderList.tsx": "W2-L",
    "core/oncall-frontend/src/pages/PoliciesPage.tsx": "W2-M",
    "core/oncall-frontend/src/pages/SchedulesPage.tsx": "W2-M",
  };
  /** Buttons that create a part of what is on the screen, not the page's object. */
  const ALLOWED: Readonly<Record<string, string>> = {
    "core/ai-frontend/src/components/AssistantConversation.tsx":
      "New chat heads the list of conversations, inside the chat.",
    "core/dashboards-frontend/src/components/SystemDashboardsCard.tsx":
      "One card of the system page; the page's own action is the system's.",
    "core/notification-frontend/src/components/team/TeamChannelsSection.tsx":
      "One card of a team's page, beside its members and grants.",
    "core/telemetry-frontend/src/components/StreamSourcesSection.tsx":
      "One card of a stream's page; the stream is the page's object.",
    "core/secrets-frontend/src/components/SecretCreate.tsx":
      "The last row of a secret picker.",
    "plugins/healthcheck-push-frontend/src/components/PushEndpointsSection.tsx":
      "One button per endpoint, in its row.",
  };

  const isEmptyState = (node: ts.Node): boolean =>
    ["EmptyState", "ListEmptyState", "NoSystemsEmptyState"].includes(tagName(node) ?? "");

  /** Names of the components and constants a file hands to an allowed place. */
  function handedOver({ tree }: Source): Set<string> {
    const names = new Set<string>();
    visit(tree, (node) => {
      const allowed =
        (ts.isJsxAttribute(node) && node.name.getText() === "createAction") ||
        (ts.isCallExpression(node) && node.expression.getText() === "usePageCreateAction") ||
        isEmptyState(node);
      if (!allowed) return;
      visit(node, (inner) => {
        if (ts.isIdentifier(inner)) names.add(inner.text);
      });
    });
    return names;
  }

  function isInCardHeader(node: ts.Node): boolean {
    for (let at: ts.Node | undefined = node; at !== undefined; at = at.parent) {
      if (tagName(at) === "CardHeader") return true;
    }
    return false;
  }

  function isCreateButton(node: ts.Node): boolean {
    if (!ts.isJsxElement(node)) return false;
    let plus = false;
    let label = "";
    for (const child of node.children) {
      if (tagName(child) === "Plus") plus = true;
      if (ts.isJsxText(child)) label += child.text;
    }
    if (!plus) return false;
    if (/^\s*(New|Create)\s/.test(label)) return true;
    // "Add user" at the top of a card is the list's create button; "Add link"
    // inside a form adds a part.
    return /^\s*(Add|Connect)\s/.test(label) && isInCardHeader(node);
  }

  function isInAllowedPlace({ node, names }: { node: ts.Node; names: Set<string> }): boolean {
    for (let at: ts.Node | undefined = node; at !== undefined; at = at.parent) {
      if (ts.isJsxAttribute(at) && at.name.getText() === "createAction") return true;
      if (ts.isCallExpression(at) && at.expression.getText() === "usePageCreateAction") return true;
      if (isEmptyState(at)) return true;
      if (
        (ts.isVariableDeclaration(at) || ts.isFunctionDeclaration(at)) &&
        at.name !== undefined &&
        names.has(at.name.getText())
      ) {
        return true;
      }
    }
    return false;
  }

  const hits = new Map<string, string>();
  for (const source of sources) {
    const names = handedOver(source);
    visit(source.tree, (node) => {
      if (isCreateButton(node) && !isInAllowedPlace({ node, names })) {
        hits.set(source.file, place({ source, node }));
      }
    });
  }

  it("is createAction, usePageCreateAction or an empty state", () => {
    expect([...hits].filter(([file]) => !(file in REMAINING) && !(file in ALLOWED)).map(([, at]) => at)).toEqual([]);
  });

  it("lists no file that is already fixed", () => {
    const listed = [...Object.keys(REMAINING), ...Object.keys(ALLOWED)];
    expect(listed.filter((file) => !hits.has(file))).toEqual([]);
  });
});

describe("a detail page says how its object is doing (X-7)", () => {
  /** Routes that record a visit but show no status in the header. */
  const NO_STATUS: Readonly<Record<string, string>> = {
    "dashboards.view": "A dashboard has no status; its panels have.",
  };
  /** The page file of each route that records a visit or shows one object. */
  const PAGES: Readonly<Record<string, string>> = {
    "catalog.systemDetail": "core/catalog-frontend/src/components/system-hub/SystemHubPage.tsx",
    "catalog.systemTab": "core/catalog-frontend/src/components/system-hub/SystemHubPage.tsx",
    "incident.detail": "core/incident-frontend/src/pages/IncidentDetailPage.tsx",
    "maintenance.detail": "core/maintenance-frontend/src/pages/MaintenanceDetailPage.tsx",
    "problems.detail": "core/problems-frontend/src/pages/ProblemPage.tsx",
    "slo.detail": "core/slo-frontend/src/pages/SloDetailPage.tsx",
    "oncall.pageDetail": "core/oncall-frontend/src/pages/PageDetailPage.tsx",
    "automation.runDetail": "core/automation-frontend/src/pages/RunDetailPage.tsx",
    "secrets.detail": "core/secrets-frontend/src/pages/SecretDetailPage.tsx",
  };

  it("knows the page of every route that records a visit", () => {
    const unknown = routes
      .filter((route) => route.recent !== undefined)
      .map((route) => route.id)
      .filter((id) => !(id in PAGES) && !(id in NO_STATUS));
    expect(unknown).toEqual([]);
  });

  it.each(Object.entries(PAGES))("%s passes status to PageLayout", (_id, file) => {
    const source = sources.find((candidate) => candidate.file === file);
    let passes = false;
    if (source) {
      visit(source.tree, (node) => {
        if (tagName(node) === "PageLayout" && hasAttribute({ node, name: "status" })) passes = true;
      });
    }
    expect(passes).toBe(true);
  });
});

describe("a refused object reads like a missing one (X-5)", () => {
  /** The object comes out of a list the person may read, so it is never refused on its own. */
  const FROM_A_LIST: Readonly<Record<string, string>> = {
    "core/auth-frontend/src/components/RoleEditorPage.tsx": "getRoles",
    "core/auth-frontend/src/components/SignInMethodSetupPage.tsx": "getStrategies",
    "core/gitops-frontend/src/pages/ProviderEditorPage.tsx": "listProviders",
    "core/integration-frontend/src/pages/ProviderConnectionsPage.tsx": "listProviders",
    "core/notification-frontend/src/pages/DeliveryChannelSetupPage.tsx": "getDeliveryStrategies",
    "core/secrets-frontend/src/pages/SecretDetailPage.tsx": "listSecrets",
    "core/storage-frontend/src/pages/AdapterSetupPage.tsx": "getOverview",
  };

  const offenders = sources
    .filter(({ text }) => text.includes("<NotFound") && text.includes("<QueryErrorState"))
    .filter(({ text }) => !/\b(?:isObjectMissing|isRefusal)\(/.test(text))
    .map(({ file }) => file);

  it("pages ask isObjectMissing or isRefusal before they show an error", () => {
    // "You do not have access to the incident" says that the incident exists.
    expect(offenders.filter((file) => !(file in FROM_A_LIST))).toEqual([]);
  });

  it("lists no page that does ask", () => {
    expect(Object.keys(FROM_A_LIST).filter((file) => !offenders.includes(file))).toEqual([]);
  });
});

describe("page parts come from the kit", () => {
  it("no page draws its own button (AI-42)", () => {
    const hits = sources
      .filter(({ file }) => /^(?!core\/ui\/).*Page\.tsx$/.test(file))
      .flatMap((source) => {
        const found: string[] = [];
        visit(source.tree, (node) => {
          if (tagName(node) === "button") found.push(place({ source, node }));
        });
        return found;
      });
    expect(hits).toEqual([]);
  });

  it("a settings section holds no second card (GH-42)", () => {
    const CARDS = new Set(["Card", "Panel", "SectionCard"]);
    const hits = sources.flatMap((source) => {
      const found: string[] = [];
      visit(source.tree, (node) => {
        if (!ts.isJsxElement(node) || tagName(node) !== "SettingsSection") return;
        const children = node.children.filter(
          (child) => !(ts.isJsxText(child) && child.text.trim() === ""),
        );
        const only = children.length === 1 ? children[0] : undefined;
        if (only && CARDS.has(tagName(only) ?? "")) found.push(place({ source, node: only }));
      });
      return found;
    });
    expect(hits).toEqual([]);
  });

  it("a box that scrolls above the page starts at its own top (LATE-15)", () => {
    // `fixed` and scrolling: its sticky parts would else keep the distance of
    // the app's top bar, which is not in there.
    const hits = sources.flatMap((source) => {
      const found: string[] = [];
      visit(source.tree, (node) => {
        if (!ts.isStringLiteralLike(node)) return;
        const classes = node.text.split(/\s+/);
        const scrolls = classes.some((name) => /^overflow(-y)?-(auto|scroll)$/.test(name));
        if (
          classes.includes("fixed") &&
          (scrolls || classes.includes("flex-col")) &&
          !classes.includes("pointer-events-none") &&
          !classes.includes("[--shell-top-offset:0px]")
        ) {
          found.push(place({ source, node }));
        }
      });
      return found;
    });
    expect(hits).toEqual([]);
  });
});
