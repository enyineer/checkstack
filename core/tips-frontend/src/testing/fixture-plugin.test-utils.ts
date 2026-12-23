/**
 * Test-only fake domain plugins for the tour and tip tests.
 *
 * `tips-frontend` is a platform package: it must not depend on a domain plugin
 * (catalog, healthcheck, ...), not even for tests. These fixtures declare the
 * same kinds of definitions a real domain plugin ships (metadata, a
 * team-scopable resource, a contract with a list query and a create mutation,
 * IA-placed routes and a tour contribution) using only platform packages, so
 * the tests exercise the real gate and tour machinery end to end.
 */
import {
  createRoutes,
  defineResource,
  definePluginMetadata,
  IaNodes,
  navAnchor,
  proc,
  resolveRoute,
} from "@checkstack/common";
import {
  FIRST_STEPS_CHAPTER_ID,
  defineTourChapter,
  defineTourContribution,
  defineTourStepContribution,
} from "@checkstack/tips-common";
import { z } from "zod";

// ---------------------------------------------------------------------------
// Widgets: owns a chapter with view + edit levels and a First steps step.
// ---------------------------------------------------------------------------

export const widgetsPluginMetadata = definePluginMetadata({
  pluginId: "widgets",
  title: "Widgets",
});

const widgetResource = defineResource({
  plugin: widgetsPluginMetadata,
  id: "widget",
  label: "Widget",
  labelPlural: "Widgets",
  levels: {
    read: { description: "View widgets" },
    manage: { description: "Create, update, and delete widgets" },
  },
});

/** Rules by name, for `proc({ access })` and held-rule ids in tests. */
export const widgetsAccess = { widget: widgetResource.rules };
/** Resource types by name, for team grants in tests. */
export const widgetsResourceTypes = { widget: widgetResource.type };

const WidgetSchema = z.object({ id: z.string(), name: z.string().max(200) });

export const widgetsContract = {
  listWidgets: proc({
    ai: {
      title: "Test tool",
      effect: "read",
      description: "List the widgets with their ids and names.",
    },
    userType: "public",
    access: [widgetsAccess.widget.read],
    instanceAccess: { by: "listFilter" },
  })
    .input(z.object({}))
    .output(z.object({ widgets: z.array(WidgetSchema) })),

  createWidget: proc({
    docs: {
      summary: "Create a widget",
      sideEffects: ["Creates the widget and writes an owning-team grant."],
      idempotent: false,
    },
    ai: {
      title: "Test tool",
      effect: "mutate",
      description: "Create a new widget with a name.",
      preview: { summary: 'Create widget "{input.name}".' },
    },
    userType: "authenticated",
    access: [widgetsAccess.widget.manage],
    instanceAccess: { by: "create", teamIdParam: "teamId", idField: "id" },
  })
    .input(
      z.object({ name: z.string().min(1).max(200), teamId: z.string().max(200).optional() }),
    )
    .output(WidgetSchema),
};

export const widgetsRoutes = createRoutes({
  plugin: { pluginId: "widgets" },
  routes: {
    home: {
      path: "/",
      ia: { parent: IaNodes.systems, icon: "Box", label: "Widgets", order: 90 },
    },
    galleries: {
      path: "/galleries",
      ia: { parent: IaNodes.systems, icon: "Boxes", label: "Galleries", order: 91 },
    },
  },
});

/** Href of the "add a widget" flow. */
export const widgetsCreateHref = `${resolveRoute(widgetsRoutes.routes.home)}?create=true`;

export const widgetsTourContribution = defineTourContribution({
  chapters: [
    defineTourChapter({
      plugin: widgetsPluginMetadata,
      id: "widgets",
      title: "Widgets",
      promise: "Widgets are the things you look after.",
      order: 20,
      since: "1.0.0",
      covers: [widgetsRoutes.routes.home, widgetsRoutes.routes.galleries],
      levels: [
        {
          level: "view",
          gate: widgetsContract.listWidgets,
          promise: "Find a widget and see how it is doing.",
          steps: [
            {
              id: "list",
              title: "Browse widgets",
              text: "Widgets lists every widget you can see.",
              anchor: navAnchor(widgetsRoutes.routes.home),
              route: widgetsRoutes.routes.home,
            },
            {
              id: "galleries",
              title: "Use galleries",
              text: "Galleries bundle widgets so you can find them quickly.",
              anchor: navAnchor(widgetsRoutes.routes.galleries),
              route: widgetsRoutes.routes.galleries,
            },
          ],
        },
        {
          level: "edit",
          gate: widgetsContract.createWidget,
          promise: "Find your widgets, and add and organize them.",
          steps: [
            {
              id: "add",
              title: "Add a widget",
              text: "Register a widget. A name is enough to start.",
              anchor: navAnchor(widgetsRoutes.routes.home),
              route: widgetsRoutes.routes.home,
              action: {
                label: "Add a widget",
                gate: widgetsContract.createWidget,
                href: widgetsCreateHref,
              },
            },
          ],
        },
      ],
    }),
  ],
  steps: [
    defineTourStepContribution({
      chapter: FIRST_STEPS_CHAPTER_ID,
      order: 10,
      step: {
        id: "add-widget",
        title: "Add a widget",
        text: "Register the first widget. Everything else attaches to it.",
        anchor: navAnchor(widgetsRoutes.routes.home),
        gate: widgetsContract.createWidget,
        action: {
          label: "Add a widget",
          gate: widgetsContract.createWidget,
          href: widgetsCreateHref,
        },
      },
    }),
  ],
});

// ---------------------------------------------------------------------------
// Gadgets: a second plugin that only adds a First steps step, so the tests can
// combine contributions from more than one plugin.
// ---------------------------------------------------------------------------

export const gadgetsPluginMetadata = definePluginMetadata({
  pluginId: "gadgets",
  title: "Gadgets",
});

const gadgetResource = defineResource({
  plugin: gadgetsPluginMetadata,
  id: "gadget",
  label: "Gadget",
  labelPlural: "Gadgets",
  levels: {
    read: { description: "View gadgets" },
    manage: { description: "Create, update, and delete gadgets" },
  },
});

export const gadgetsAccess = { gadget: gadgetResource.rules };

export const gadgetsContract = {
  createGadget: proc({
    docs: {
      summary: "Create a gadget",
      sideEffects: ["Creates the gadget and writes an owning-team grant."],
      idempotent: false,
    },
    ai: {
      title: "Test tool",
      effect: "mutate",
      description: "Create a new gadget with a name.",
      preview: { summary: 'Create gadget "{input.name}".' },
    },
    userType: "authenticated",
    access: [gadgetsAccess.gadget.manage],
    instanceAccess: { by: "create", teamIdParam: "teamId", idField: "id" },
  })
    .input(
      z.object({ name: z.string().min(1).max(200), teamId: z.string().max(200).optional() }),
    )
    .output(z.object({ id: z.string(), name: z.string().max(200) })),
};

export const gadgetsRoutes = createRoutes({
  plugin: { pluginId: "gadgets" },
  routes: {
    home: {
      path: "/",
      ia: { parent: IaNodes.monitors, icon: "Wrench", label: "Gadgets", order: 90 },
    },
  },
});

export const gadgetsTourContribution = defineTourContribution({
  steps: [
    defineTourStepContribution({
      chapter: FIRST_STEPS_CHAPTER_ID,
      order: 20,
      step: {
        id: "attach-gadget",
        title: "Attach a gadget",
        text: "Create a gadget and attach it to a widget so it is watched.",
        anchor: navAnchor(gadgetsRoutes.routes.home),
        route: gadgetsRoutes.routes.home,
        gate: gadgetsContract.createGadget,
        action: {
          label: "Open gadgets",
          gate: gadgetsContract.createGadget,
          href: resolveRoute(gadgetsRoutes.routes.home),
        },
      },
    }),
  ],
});
