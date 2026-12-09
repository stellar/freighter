import * as React from "react";
import * as SheetPrimitive from "@radix-ui/react-dialog";
import classNames from "classnames";

import {
  registerCoveredOpenSheet,
  SheetVisibilityContext,
} from "popup/helpers/sidebarOverlay";

/*
  Picking up the Sheet component from [shadcn](https://ui.shadcn.com/docs/components/sheet)
  with some slight modifications.
  * Removing some styles to align with our design system.
  * Adding a screen reader only component to hide the title from the screen reader. @radix-ui/react-dialog requires a title to be passed in for screen reader accessibility, but we don't want to show it to the user.
*/

// Matches `data-[state=closed]:duration-300` on SheetContent.
const SHEET_EXIT_MS = 300;

function Sheet({
  open,
  onOpenChange,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Root>) {
  // In the sidebar, a dApp request hides open sheets on the screen under it
  // (helpers/sidebarOverlay.ts). Hide this one without telling its screen, so
  // it comes back once the request is done. Radix unmounts closed content, so
  // it comes back at its first pane.
  const { isHidden, isCoveringBase } = React.useContext(SheetVisibilityContext);
  React.useEffect(() => {
    if (isCoveringBase && isHidden && open) {
      return registerCoveredOpenSheet(SHEET_EXIT_MS);
    }
    return undefined;
  }, [isCoveringBase, isHidden, open]);
  return (
    <SheetPrimitive.Root
      data-slot="sheet"
      open={open === undefined ? undefined : open && !isHidden}
      onOpenChange={isHidden ? undefined : onOpenChange}
      {...props}
    />
  );
}

function SheetTrigger({
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Trigger>) {
  return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />;
}

function SheetClose({
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Close>) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />;
}

function SheetPortal({
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Portal>) {
  return <SheetPrimitive.Portal data-slot="sheet-portal" {...props} />;
}

function SheetOverlay({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Overlay>) {
  return (
    <SheetPrimitive.Overlay
      data-slot="sheet-overlay"
      className={classNames(
        "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 fixed inset-0 z-50 bg-black/50",
        className,
      )}
      {...props}
    />
  );
}

function SheetContent({
  className,
  children,
  side = "right",
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Content> & {
  side?: "top" | "right" | "bottom" | "left";
}) {
  return (
    <SheetPortal>
      <SheetOverlay className={className} />
      <SheetPrimitive.Content
        data-slot="sheet-content"
        className={classNames(
          "bg-background data-[state=open]:animate-in data-[state=closed]:animate-out fixed z-50 flex flex-col shadow-lg outline-none transition ease-in-out data-[state=closed]:duration-300 data-[state=open]:duration-500",
          side === "right" &&
            "data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right inset-y-0 right-0 h-full w-3/4 border-l sm:max-w-sm",
          side === "left" &&
            "data-[state=closed]:slide-out-to-left data-[state=open]:slide-in-from-left inset-y-0 left-0 h-full w-3/4 border-r sm:max-w-sm",
          side === "top" &&
            "data-[state=closed]:slide-out-to-top data-[state=open]:slide-in-from-top inset-x-0 top-0 h-auto border-b",
          side === "bottom" &&
            "data-[state=closed]:slide-out-to-bottom data-[state=open]:slide-in-from-bottom inset-x-0 bottom-0 h-auto",
          className,
        )}
        {...props}
      >
        {children}
      </SheetPrimitive.Content>
    </SheetPortal>
  );
}

function SheetHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-header"
      className={classNames("flex flex-col gap-1.5 p-4", className)}
      {...props}
    />
  );
}

function SheetFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-footer"
      className={classNames("mt-auto flex flex-col gap-2 p-4", className)}
      {...props}
    />
  );
}

function SheetTitle({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Title>) {
  return (
    <SheetPrimitive.Title
      data-slot="sheet-title"
      className={classNames("text-foreground font-semibold", className)}
      {...props}
    />
  );
}

function SheetDescription({
  className,
  ...props
}: React.ComponentProps<typeof SheetPrimitive.Description>) {
  return (
    <SheetPrimitive.Description
      data-slot="sheet-description"
      className={classNames("text-muted-foreground text-sm", className)}
      {...props}
    />
  );
}

/*
  This is a wrapper for the SheetTitle component that is used to hide the title from the screen reader.
  SheetContent requires a title to be passed in for screen reader accessibility, but we don't want to show it to the user.
*/
function ScreenReaderOnly({
  className,
  children,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div className={classNames("sr-only", className)} {...props}>
      {children}
    </div>
  );
}

export {
  Sheet,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetFooter,
  SheetTitle,
  SheetDescription,
  ScreenReaderOnly,
};
