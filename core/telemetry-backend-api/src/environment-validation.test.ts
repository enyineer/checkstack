import { describe, expect, it, mock } from "bun:test";
import { createEnvironmentValidator } from "./environment-validation";

describe("createEnvironmentValidator", () => {
  it("skips the catalog for no environment and for an unchanged one", async () => {
    const environmentExists = mock(async () => false);
    const validate = createEnvironmentValidator({ environmentExists });
    await validate({ environmentId: null });
    await validate({ environmentId: undefined });
    expect(environmentExists).not.toHaveBeenCalled();
  });

  it("accepts an environment the catalog knows", async () => {
    const validate = createEnvironmentValidator({
      environmentExists: async (id) => id === "env-prod",
    });
    await validate({ environmentId: "env-prod" });
  });

  it("rejects an unknown environment with a clear error", async () => {
    const validate = createEnvironmentValidator({
      environmentExists: async () => false,
    });
    await expect(validate({ environmentId: "nope" })).rejects.toThrow(
      /This environment does not exist/,
    );
  });
});
