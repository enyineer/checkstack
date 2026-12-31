import React, { useMemo, useState } from "react";
import { User, ChevronDown } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "./Popover";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "./Sheet";
import { MenuCloseContext, MenuList, DropdownMenuLabel, DropdownMenuSeparator } from "./Menu";
import { useIsMobile } from "../hooks/useIsMobile";
import { cn, focusRing, touchTarget } from "../utils";
import {
  DESKTOP_POPOVER_CONTENT_CLASS,
  shouldRenderProfileHeaderLink,
} from "./UserMenu.logic";

interface UserMenuProps {
  user: {
    email?: string;
    name?: string;
    image?: string;
  };
  /**
   * Optional href for the profile link rendered in the user info header.
   * When provided, the name/email header becomes a focusable anchor that
   * navigates to the profile page - supporting middle-click / open-in-new-tab.
   * UserMenu must NOT import router hooks, so the caller is responsible for
   * constructing this href (e.g. `resolveRoute(authRoutes.routes.profile)`).
   */
  profileHref?: string;
  children?: React.ReactNode;
  className?: string;
}

export const UserMenu: React.FC<UserMenuProps> = ({
  user,
  profileHref,
  children,
  className,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const isMobile = useIsMobile();

  const closeContextValue = useMemo(
    () => ({ onClose: () => setIsOpen(false) }),
    [],
  );

  const trigger = (
    <button
      // The name label is hidden below `md` and the avatar is decorative, so
      // without this the trigger has no accessible name at mobile widths.
      aria-label={`Account menu for ${user.name || user.email || "user"}`}
      className={cn(
        // Below `md` the trigger collapses to a bare avatar: the name label and
        // the chevron are both dropped, so the pill's horizontal padding would
        // otherwise leave a lopsided tap target around a single 24px circle.
        "flex items-center gap-2 px-1.5 py-1.5 md:px-3 rounded-md hover:bg-accent transition-all border border-transparent hover:border-border",
        "justify-center md:justify-start",
        focusRing,
        touchTarget,
        isOpen && "bg-accent border-border",
        className,
      )}
      type="button"
    >
      <div
        data-avatar
        className="w-6 h-6 rounded-full bg-hover flex items-center justify-center text-primary"
      >
        {user.image ? (
          <img
            src={user.image}
            data-avatar
            alt={user.name || "User"}
            className="w-full h-full rounded-full object-cover"
          />
        ) : (
          <User size={14} />
        )}
      </div>
      <span className="text-sm font-medium text-foreground hidden md:inline-block max-w-[120px] truncate">
        {user.name || user.email}
      </span>
      {/* The chevron signals "this opens a menu" next to a text label. With the
          label gone on mobile it only adds a second glyph to an already-crowded
          bar, and the avatar alone reads as a menu affordance. */}
      <ChevronDown
        size={14}
        className={cn(
          "hidden md:block text-muted-foreground transition-transform",
          isOpen && "rotate-180",
        )}
      />
    </button>
  );

  const userInfoContent = (
    <div className="flex flex-col">
      <span className="text-sm font-bold text-foreground truncate group-hover/profile:underline group-focus-visible/profile:underline">
        {user.name || "User"}
      </span>
      <span className="text-xs font-normal text-muted-foreground truncate">
        {user.email}
      </span>
    </div>
  );

  const userInfo = shouldRenderProfileHeaderLink(profileHref) ? (
    <a
      href={profileHref}
      onClick={() => setIsOpen(false)}
      className={cn(
        // No gray fill: the header is a link to the profile, but a filled
        // block reads as a hovered/selected menu item. The name underlines.
        "group/profile col-span-full block px-4 py-2 rounded-sm",
        focusRing, "focus-visible:ring-offset-1",
      )}
    >
      {userInfoContent}
      <span className="sr-only"> - Go to profile</span>
    </a>
  ) : (
    <DropdownMenuLabel>{userInfoContent}</DropdownMenuLabel>
  );

  if (isMobile) {
    return (
      <MenuCloseContext.Provider value={closeContextValue}>
        <Sheet open={isOpen} onOpenChange={setIsOpen}>
          <SheetTrigger asChild>{trigger}</SheetTrigger>
          <SheetContent
            size="full"
            className="flex flex-col p-0"
            onCloseAutoFocus={(e) => e.preventDefault()}
          >
            <SheetHeader className="px-4 py-3 border-b border-border">
              <SheetTitle className="text-base">Menu</SheetTitle>
            </SheetHeader>
            <div className="flex-1 min-h-0 overflow-y-auto p-2 flex flex-col gap-1 [&>*]:shrink-0">
              {userInfo}
              <DropdownMenuSeparator />
              <MenuList ariaLabel="Account" className="flex flex-col gap-1">
                {children}
              </MenuList>
            </div>
          </SheetContent>
        </Sheet>
      </MenuCloseContext.Provider>
    );
  }

  return (
    <MenuCloseContext.Provider value={closeContextValue}>
      <Popover open={isOpen} onOpenChange={setIsOpen}>
        <PopoverTrigger asChild>{trigger}</PopoverTrigger>
        <PopoverContent
          align="end"
          className={DESKTOP_POPOVER_CONTENT_CLASS}
          onCloseAutoFocus={(e) => e.preventDefault()}
        >
          {userInfo}
          <DropdownMenuSeparator />
          <MenuList ariaLabel="Account">{children}</MenuList>
        </PopoverContent>
      </Popover>
    </MenuCloseContext.Provider>
  );
};
