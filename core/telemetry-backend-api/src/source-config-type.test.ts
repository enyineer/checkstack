import { describe, expect, it } from "bun:test";
import { Versioned } from "@checkstack/common";
import { z } from "zod";
import type { TelemetrySourceExtensionPoint, TelemetrySourceTypeDefinition } from "./index";

describe("telemetrySourceExtensionPoint", () => {
  it("infers the config type from the definition, inline", () => {
    let streamId: string | undefined;
    const point: TelemetrySourceExtensionPoint = {
      register<TConfig>(definition: TelemetrySourceTypeDefinition<TConfig>) {
        streamId = definition.derive?.getInputStreamId(
          definition.config.validate({ stream: "s-1" }),
        );
      },
    };

    // `config.stream` compiles only when `register` is generic over the config.
    point.register({
      id: "derived",
      label: "Derived",
      description: "Derives metrics from a stream.",
      signals: ["metrics"],
      config: new Versioned({ version: 1, schema: z.object({ stream: z.string() }) }),
      derive: {
        fromSignal: "logs",
        getInputStreamId: (config) => config.stream,
        process: async () => {},
      },
    });

    expect(streamId).toBe("s-1");
  });
});
