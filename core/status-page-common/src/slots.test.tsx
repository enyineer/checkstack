import { describe, expect, test } from "bun:test";
import type React from "react";
import { extensionScope } from "@checkstack/frontend-api";
import { z } from "zod";
import { defineStatusWidgetRenderer, statusWidgetRenderer } from "./slots";
import type { StatusWidgetRendererProps } from "./slots";

const LatencyDtoSchema = z.object({ p95Ms: z.number() });
type LatencyDto = z.infer<typeof LatencyDtoSchema>;

const LatencyRenderer: React.FC<StatusWidgetRendererProps<LatencyDto>> = ({
  data,
}) => <span>{data.p95Ms}</span>;

const OtherRenderer: React.FC<StatusWidgetRendererProps<{ title: string }>> = ({
  data,
}) => <span>{data.title}</span>;

describe("statusWidgetRenderer", () => {
  test("renders the typed component only for data that parses", () => {
    const render = statusWidgetRenderer({
      dtoSchema: LatencyDtoSchema,
      component: LatencyRenderer,
    });
    expect(render({ data: { p95Ms: 12 } })).not.toBeNull();
    expect(render({ data: { p95Ms: "fast" } })).toBeNull();
  });

  test("type level: a renderer for another DTO does not compile", () => {
    statusWidgetRenderer({
      dtoSchema: LatencyDtoSchema,
      // @ts-expect-error the component draws a different DTO than the schema parses
      component: OtherRenderer,
    });
    defineStatusWidgetRenderer({
      scope: extensionScope({ plugin: { pluginId: "acme" } }),
      id: "latency",
      dtoSchema: LatencyDtoSchema,
      // @ts-expect-error the component draws a different DTO than the schema parses
      component: OtherRenderer,
    });
    expect(true).toBe(true);
  });
});

describe("defineStatusWidgetRenderer widget type id", () => {
  const widget = {
    dtoSchema: LatencyDtoSchema,
    component: LatencyRenderer,
  };

  test("qualifies the local id with the plugin id by default", () => {
    const ext = defineStatusWidgetRenderer({
      scope: extensionScope({ plugin: { pluginId: "acme" } }),
      id: "latency",
      ...widget,
    });
    expect(ext.metadata?.widgetTypeId).toBe("acme.latency");
  });

  test("a plugin on the alias list contributes under the declared namespace", () => {
    const ext = defineStatusWidgetRenderer({
      scope: extensionScope({ plugin: { pluginId: "incident" } }),
      id: "incidents",
      idNamespace: "statuspage",
      ...widget,
    });
    expect(ext.metadata?.widgetTypeId).toBe("statuspage.incidents");
  });

  test("a plugin that is not on the alias list cannot squat another namespace", () => {
    expect(() =>
      defineStatusWidgetRenderer({
        scope: extensionScope({ plugin: { pluginId: "acme" } }),
        id: "incidents",
        idNamespace: "statuspage",
        ...widget,
      }),
    ).toThrow("not on the declared alias list");
  });
});

describe("statusWidgetRenderer props", () => {
  test("passes the host's mention resolver and detail builder through", () => {
    let seen: StatusWidgetRendererProps<LatencyDto> | undefined;
    const render = statusWidgetRenderer({
      dtoSchema: LatencyDtoSchema,
      component: (props: StatusWidgetRendererProps<LatencyDto>) => {
        seen = props;
        return null;
      },
    });
    const resolveMention = () => "/x";
    const buildDetailHref = () => "/y";
    const element = render({
      data: { p95Ms: 1 },
      label: "L",
      resolveMention,
      buildDetailHref,
    });
    expect(element?.props).toMatchObject({
      label: "L",
      resolveMention,
      buildDetailHref,
      data: { p95Ms: 1 },
    });
    expect(seen).toBeUndefined(); // created, not rendered
  });
});
