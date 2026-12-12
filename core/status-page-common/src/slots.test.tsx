import { describe, expect, test } from "bun:test";
import type React from "react";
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
      pluginMetadata: { pluginId: "acme" },
      id: "latency",
      dtoSchema: LatencyDtoSchema,
      // @ts-expect-error the component draws a different DTO than the schema parses
      component: OtherRenderer,
    });
    expect(true).toBe(true);
  });
});
