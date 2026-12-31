import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { useState } from "react";
import { Link, MemoryRouter, useLocation, useNavigate, type NavigateFunction } from "react-router";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "./Dialog";
import { Popover, PopoverContent, PopoverTrigger } from "./Popover";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "./Sheet";

afterEach(() => cleanup());

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 10)));

interface Parts {
  Root: typeof Sheet | typeof Dialog | typeof Popover;
  Trigger: typeof SheetTrigger | typeof DialogTrigger | typeof PopoverTrigger;
  Content: typeof SheetContent | typeof DialogContent | typeof PopoverContent;
  title: React.ReactNode;
}

const OVERLAYS: ReadonlyArray<[string, Parts]> = [
  ["Sheet", { Root: Sheet, Trigger: SheetTrigger, Content: SheetContent, title: <SheetTitle>T</SheetTitle> }],
  ["Dialog", { Root: Dialog, Trigger: DialogTrigger, Content: DialogContent, title: <DialogTitle>T</DialogTitle> }],
  ["Popover", { Root: Popover, Trigger: PopoverTrigger, Content: PopoverContent, title: null }],
];

const links = (
  <>
    <Link to="/other">other</Link>
    <Link to="/here">this page</Link>
    <Link to="/here?tab=2" data-keeps-overlay="">
      tab
    </Link>
    <Link to="/here" onClick={(event) => event.stopPropagation()}>
      stops
    </Link>
    <a href="#anchor">anchor</a>
  </>
);

function setup({
  parts,
  controlled,
  closeOnNavigate,
  onOpenChange = () => {},
}: {
  parts: Parts;
  controlled: boolean;
  closeOnNavigate?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const { Root, Trigger, Content, title } = parts;
  let navigate: NavigateFunction | undefined;
  const Harness = () => {
    navigate = useNavigate();
    const [open, setOpen] = useState(false);
    return (
      <Root
        {...(controlled ? { open } : {})}
        onOpenChange={(next) => {
          onOpenChange(next);
          setOpen(next);
        }}
        closeOnNavigate={closeOnNavigate}
      >
        <Trigger>open it</Trigger>
        <Content aria-describedby={undefined}>
          {title}
          <p>overlay body</p>
          {links}
        </Content>
      </Root>
    );
  };
  const view = render(
    <MemoryRouter initialEntries={["/here"]}>
      <Harness />
    </MemoryRouter>,
  );
  fireEvent.click(view.getByText("open it"));
  const isOpen = () => view.queryByText("overlay body") !== null;
  return {
    view,
    isOpen,
    go: async (to: string | number) => {
      await act(async () => {
        await (typeof to === "number" ? navigate?.(to) : navigate?.(to));
      });
      await settle();
    },
    click: async (text: string, init?: MouseEventInit) => {
      fireEvent.click(view.getByText(text), init);
      await settle();
    },
  };
}

describe.each(OVERLAYS)("%s closes when the app moves on", (_name, parts) => {
  describe.each([
    ["controlled", true],
    ["uncontrolled", false],
  ])("%s", (_mode, controlled) => {
    it("closes on navigate() to another page, telling onOpenChange once", async () => {
      const onOpenChange = mock();
      const overlay = setup({ parts, controlled, onOpenChange });
      expect(overlay.isOpen()).toBe(true);
      onOpenChange.mockClear();
      await overlay.go("/other");
      await waitFor(() => expect(overlay.isOpen()).toBe(false));
      expect(onOpenChange.mock.calls).toEqual([[false]]);
    });

    it("closes on a link to another page", async () => {
      const overlay = setup({ parts, controlled });
      await overlay.click("other");
      expect(overlay.isOpen()).toBe(false);
    });

    it("closes on Back", async () => {
      const overlay = setup({ parts, controlled });
      await overlay.click("other");
      fireEvent.click(overlay.view.getByText("open it"));
      await overlay.go(-1);
      expect(overlay.isOpen()).toBe(false);
    });

    it("closes on a link to the page already shown, even one that stops propagation", async () => {
      for (const text of ["this page", "stops"]) {
        const overlay = setup({ parts, controlled });
        await overlay.click(text);
        expect(overlay.isOpen()).toBe(false);
        cleanup();
      }
    });

    it("stays for query and hash changes, an anchor, a marked link and a modified click", async () => {
      const overlay = setup({ parts, controlled });
      await overlay.go("/here?filter=1");
      await overlay.go("/here?filter=1#section");
      await overlay.click("anchor");
      await overlay.click("tab");
      await overlay.click("this page", { ctrlKey: true });
      await overlay.click("this page", { metaKey: true });
      expect(overlay.isOpen()).toBe(true);
    });

    it("stays when the overlay opts out", async () => {
      const overlay = setup({ parts, controlled, closeOnNavigate: false });
      await overlay.click("this page");
      await overlay.go("/other");
      expect(overlay.isOpen()).toBe(true);
    });
  });

  it("opens when its open state comes with the new address", async () => {
    const { Root, Content, title } = parts;
    let navigate: NavigateFunction | undefined;
    const Harness = () => {
      navigate = useNavigate();
      const { pathname } = useLocation();
      return (
        <Root open={pathname === "/here/run"} onOpenChange={() => {}}>
          <Content aria-describedby={undefined}>
            {title}
            <p>overlay body</p>
          </Content>
        </Root>
      );
    };
    const view = render(
      <MemoryRouter initialEntries={["/here"]}>
        <Harness />
      </MemoryRouter>,
    );
    await act(async () => {
      await navigate?.("/here/run");
    });
    await settle();
    expect(view.queryByText("overlay body")).not.toBeNull();
  });

  it("works with no router at all", () => {
    const { Root, Trigger, Content, title } = parts;
    const view = render(
      <Root>
        <Trigger>open it</Trigger>
        <Content aria-describedby={undefined}>
          {title}
          <a href="/elsewhere">away</a>
        </Content>
      </Root>,
    );
    fireEvent.click(view.getByText("open it"));
    expect(view.getByText("away")).toBeTruthy();
  });
});

describe("focus", () => {
  it("does not go back to the trigger when a navigation closed the overlay", async () => {
    const overlay = setup({ parts: OVERLAYS[0]![1], controlled: false });
    await overlay.go("/other");
    await settle();
    expect(document.activeElement).not.toBe(overlay.view.getByText("open it"));
  });
});
