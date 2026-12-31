import { describe, expect, it } from "bun:test";
import { scriptPackagesContract } from "./rpc-contract";

describe("reportSatelliteSyncState", () => {
  it("is callable by services only", () => {
    const { meta } = scriptPackagesContract.reportSatelliteSyncState["~orpc"];
    expect(meta.userType).toBe("service");
  });
});
