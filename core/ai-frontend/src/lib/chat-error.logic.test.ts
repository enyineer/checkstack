import { describe, expect, test } from "bun:test";
import { userFacingErrorText } from "@checkstack/common";
import { chatResponseError } from "./chat-error.logic";

const text = async (response: Response) =>
  userFacingErrorText({ error: await chatResponseError({ response }), fallback: "No answer." });

describe("chatResponseError", () => {
  test("shows the sentence of the server, never its JSON", async () => {
    const response = Response.json(
      { error: "This AI connection no longer exists. Choose another one." },
      { status: 500 },
    );
    expect(await text(response)).toBe("This AI connection no longer exists. Choose another one.");
  });

  test("a proxy page becomes a plain sentence", async () => {
    const shown = await text(new Response("<html>502 Bad Gateway</html>", { status: 502 }));
    expect(shown).not.toContain("html");
    expect(shown).toContain("Something went wrong on the server");
  });
});
