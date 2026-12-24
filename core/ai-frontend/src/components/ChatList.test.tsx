import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@checkstack/test-utils-frontend";
import { ChatList, type ChatListProps } from "./ChatList";

afterEach(() => cleanup());

const list = (props: Partial<ChatListProps>) =>
  render(
    <ChatList
      chats={[]}
      archivedChats={[]}
      loading={false}
      onReload={() => {}}
      activeId={undefined}
      onOpen={() => {}}
      onNew={() => {}}
      onDelete={() => {}}
      onRestore={() => {}}
      {...props}
    />,
  );

describe("ChatList", () => {
  it("does not say that there are no chats while it reads them", () => {
    const view = list({ loading: true });
    expect(view.getByTestId("chats-loading")).toBeTruthy();
    expect(view.queryByText("No chats yet.")).toBeNull();
  });

  it("says so once it knows", () => {
    expect(list({}).getByText("No chats yet.")).toBeTruthy();
  });
});
