import { createMockLogger } from "@checkstack/test-utils-backend";
import { expect, mock, test } from "bun:test";
import { createPasswordReset } from "./password-reset";

test("the reset link goes out as account mail, so never to a typed-in channel address", async () => {
  const sendTransactional = mock(
    async (_input: { delivery?: string; userId: string }) => ({
      deliveredCount: 1,
      results: [],
    }),
  );
  const { sendResetPassword } = createPasswordReset({
    db: {
      select: () => ({
        from: () => ({ where: () => ({ limit: async () => [{ id: "account" }] }) }),
      }),
    } as never,
    sendTransactional,
    baseUrl: "https://checkstack.example.com",
    logger: createMockLogger(),
    authCache: {} as never,
    mayCreatePassword: async () => false,
  });
  await sendResetPassword({ user: { id: "ada" }, token: "t" });
  await Bun.sleep(1);
  expect(sendTransactional.mock.calls[0]?.[0]).toMatchObject({
    userId: "ada",
    delivery: "account",
  });
});
