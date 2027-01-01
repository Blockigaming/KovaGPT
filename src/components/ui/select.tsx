"use client";

import * as React from "react";
import * as SelectPrimitive from "@radix-ui/react-select";
import { Check, ChevronDown, ChevronUp } from "./reference-icons";

import { cn } from "@/lib/utils";

const Select = SelectPrimitive.Root;

const SelectGroup = SelectPrimitive.Group;

const SelectValue = SelectPrimitive.Value;

const SelectTrigger = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Trigger>
>(({ className, children, ...props }, ref) => (
  <SelectPrimitive.Trigger
    data-slot="select-trigger"
    data-ui-reference="chatgpt.select-control"
    ref={ref}
    className={cn(
      "font-[family-name:var(--font-ui)] flex min-h-9 w-full min-w-0 max-w-full items-center justify-between gap-2 rounded-full border border-input bg-transparent px-4 py-2 text-base font-medium leading-5 shadow-none ring-offset-background cursor-pointer transition-colors duration-150 hover:border-foreground/25 data-[placeholder]:text-muted-foreground focus-visible:outline-none focus-visible:border-foreground/50 focus-visible:ring-0 focus-visible:ring-offset-0 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm [@media(pointer:coarse)]:min-h-11 [&>span]:min-w-0 [&>span]:text-start [&>span]:leading-snug",
      className,
    )}
    {...props}
  >
    {children}
    <SelectPrimitive.Icon asChild>
      <ChevronDown className="h-4 w-4 shrink-0 opacity-50" aria-hidden="true" />
    </SelectPrimitive.Icon>
  </SelectPrimitive.Trigger>
));
SelectTrigger.displayName = SelectPrimitive.Trigger.displayName;

const SelectScrollUpButton = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.ScrollUpButton>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.ScrollUpButton>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.ScrollUpButton
    ref={ref}
    className={cn("flex cursor-default items-center justify-center py-1", className)}
    {...props}
  >
    <ChevronUp className="h-4 w-4" />
  </SelectPrimitive.ScrollUpButton>
));
SelectScrollUpButton.displayName = SelectPrimitive.ScrollUpButton.displayName;

const SelectScrollDownButton = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.ScrollDownButton>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.ScrollDownButton>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.ScrollDownButton
    ref={ref}
    className={cn("flex cursor-default items-center justify-center py-1", className)}
    {...props}
  >
    <ChevronDown className="h-4 w-4" />
  </SelectPrimitive.ScrollDownButton>
));
SelectScrollDownButton.displayName = SelectPrimitive.ScrollDownButton.displayName;

const SelectContent = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Content> & { nativeScroll?: boolean }
>(({ className, children, position = "popper", collisionPadding = 8, ...props }, ref) => {
  const { nativeScroll = false, ...contentProps } = props;
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Content
        data-slot="select-content"
        data-ui-reference="chatgpt.menu.select"
        ref={ref}
        className={cn(
          "font-[family-name:var(--font-ui)] relative z-50 max-h-(--radix-select-content-available-height) min-w-[8rem] overflow-hidden rounded-[var(--kova-radius-menu)] border border-border bg-popover text-popover-foreground shadow-[var(--shadow-floating)] transition-[opacity,transform] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=open]:duration-[350ms] data-[state=closed]:duration-200 origin-(--radix-select-content-transform-origin)",
          position === "popper" &&
            "min-w-[min(var(--radix-select-trigger-width,8rem),var(--radix-select-content-available-width,100vw),calc(100vw-1rem))] max-w-[min(var(--radix-select-content-available-width,100vw),calc(100vw-1rem))] data-[side=bottom]:translate-y-1 data-[side=left]:-translate-x-1 data-[side=right]:translate-x-1 data-[side=top]:-translate-y-1",
          className,
        )}
        position={position}
        collisionPadding={collisionPadding}
        {...(position === "popper" ? { updatePositionStrategy: "always" as const } : {})}
        {...contentProps}
        onFocusCapture={(event) => {
          contentProps.onFocusCapture?.(event);
          // The opening keystroke lands on the trigger before this portal exists.
          if (event.target.matches(":focus-visible")) {
            event.currentTarget.dataset.keyboardNavigation = "true";
          }
        }}
        onKeyDownCapture={(event) => {
          contentProps.onKeyDownCapture?.(event);
          if (["Home", "End", "ArrowUp", "ArrowDown"].includes(event.key)) {
            event.currentTarget.dataset.keyboardNavigation = "true";
          }
        }}
        onPointerMoveCapture={(event) => {
          contentProps.onPointerMoveCapture?.(event);
          delete event.currentTarget.dataset.keyboardNavigation;
        }}
        onPointerDownCapture={(event) => {
          contentProps.onPointerDownCapture?.(event);
          delete event.currentTarget.dataset.keyboardNavigation;
        }}
      >
        {!nativeScroll && <SelectScrollUpButton />}
        <SelectPrimitive.Viewport
          className={cn(
            "p-1.5",
            position === "popper" && "w-full min-w-0",
            position === "popper" && !nativeScroll && "h-[var(--radix-select-trigger-height)]",
            nativeScroll && "min-h-0 overscroll-contain",
          )}
          style={nativeScroll ? { scrollbarWidth: "thin" } : undefined}
        >
          {children}
        </SelectPrimitive.Viewport>
        {!nativeScroll && <SelectScrollDownButton />}
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  );
});
SelectContent.displayName = SelectPrimitive.Content.displayName;

const SelectLabel = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Label>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Label>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.Label
    ref={ref}
    className={cn("px-2 py-1.5 text-xs font-medium text-muted-foreground", className)}
    {...props}
  />
));
SelectLabel.displayName = SelectPrimitive.Label.displayName;

const SelectItem = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Item>
>(({ className, children, ...props }, ref) => (
  <SelectPrimitive.Item
    data-slot="select-item"
    data-ui-reference="chatgpt.menu.select-item"
    data-select-value={props.value}
    ref={ref}
    className={cn(
      "relative flex min-h-8 w-full min-w-0 cursor-pointer select-none items-center [overflow-wrap:anywhere] rounded-xl py-1.5 pl-2 pr-8 text-sm leading-5 outline-none focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [@media(pointer:coarse)]:min-h-11",
      className,
    )}
    {...props}
    onPointerLeave={(event) => {
      props.onPointerLeave?.(event);
      // Scrolling to a keyboard target can move an option out from under a
      // stationary mouse. Don't let Radix move focus back to the listbox.
      if (event.currentTarget.closest('[role="listbox"][data-keyboard-navigation="true"]')) {
        event.preventDefault();
      }
    }}
  >
    <span className="absolute right-2 flex h-3.5 w-3.5 items-center justify-center">
      <SelectPrimitive.ItemIndicator>
        <Check className="h-4 w-4" />
      </SelectPrimitive.ItemIndicator>
    </span>
    <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
  </SelectPrimitive.Item>
));
SelectItem.displayName = SelectPrimitive.Item.displayName;

const SelectSeparator = React.forwardRef<
  React.ElementRef<typeof SelectPrimitive.Separator>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Separator>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.Separator
    ref={ref}
    className={cn("-mx-1.5 my-1.5 h-px bg-border", className)}
    {...props}
  />
));
SelectSeparator.displayName = SelectPrimitive.Separator.displayName;

export {
  Select,
  SelectGroup,
  SelectValue,
  SelectTrigger,
  SelectContent,
  SelectLabel,
  SelectItem,
  SelectSeparator,
  SelectScrollUpButton,
  SelectScrollDownButton,
};
