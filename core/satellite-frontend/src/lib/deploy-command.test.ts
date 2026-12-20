import { describe, expect, it } from "bun:test";
import {
  buildSatelliteDeployCommand,
  satelliteImage,
  SATELLITE_IMAGE_CHOICES,
} from "./deploy-command";

describe("satelliteImage", () => {
  it("names the standard and the browser image", () => {
    expect(satelliteImage({ variant: "standard" })).toBe(
      "ghcr.io/enyineer/checkstack-satellite:latest",
    );
    expect(satelliteImage({ variant: "browser" })).toBe(
      "ghcr.io/enyineer/checkstack-satellite-browser:latest",
    );
  });
});

describe("buildSatelliteDeployCommand", () => {
  const args = { clientId: "client-1", token: "tok-1" } as const;

  it("uses the standard image in both the extraction and the run line", () => {
    const command = buildSatelliteDeployCommand({ variant: "standard", ...args });
    const images = command.match(/ghcr\.io\/enyineer\/[a-z-]+:latest/g);
    expect(images).toEqual([
      "ghcr.io/enyineer/checkstack-satellite:latest",
      "ghcr.io/enyineer/checkstack-satellite:latest",
    ]);
    expect(command).not.toContain("-browser");
  });

  it("switches both lines to the browser image", () => {
    const command = buildSatelliteDeployCommand({ variant: "browser", ...args });
    const images = command.match(/ghcr\.io\/enyineer\/[a-z-]+:latest/g);
    expect(images).toEqual([
      "ghcr.io/enyineer/checkstack-satellite-browser:latest",
      "ghcr.io/enyineer/checkstack-satellite-browser:latest",
    ]);
  });

  it("keeps the credentials and the sandbox flags in both variants", () => {
    for (const variant of ["standard", "browser"] as const) {
      const command = buildSatelliteDeployCommand({ variant, ...args });
      expect(command).toContain("CHECKSTACK_SATELLITE_CLIENT_ID=client-1");
      expect(command).toContain("CHECKSTACK_SATELLITE_TOKEN=tok-1");
      expect(command).toContain("--security-opt seccomp=checkstack-userns.json");
      expect(command).toContain("--security-opt systempaths=unconfined");
    }
  });

  it("offers exactly the two variants, standard first", () => {
    expect(SATELLITE_IMAGE_CHOICES.map((choice) => choice.value)).toEqual(["standard", "browser"]);
  });
});
