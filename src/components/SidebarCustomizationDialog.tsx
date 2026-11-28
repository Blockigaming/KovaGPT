import { useLayoutEffect, type RefObject } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import type { SidebarGlyph } from "@/components/SidebarIcons";
import { t } from "@/lib/localization";
import { DEFAULT_SIDEBAR_LAYOUT, type SidebarLayout } from "@/lib/sidebar-layout.mjs";
import type { SidebarShortcutId } from "@/lib/sidebar-shortcuts.mjs";

export function SidebarCustomizationDialog({
  dialogRef,
  layout,
  availableShortcuts,
  SHORTCUT_ICONS,
  railSaveError,
  changeLayout,
  closeRailPersonalization,
}: {
  dialogRef: RefObject<HTMLDialogElement | null>;
  layout: SidebarLayout;
  availableShortcuts: readonly { id: SidebarShortcutId; label: string; to: string }[];
  SHORTCUT_ICONS: Record<SidebarShortcutId, SidebarGlyph>;
  railSaveError: string;
  changeLayout: (patch: Partial<SidebarLayout>) => void;
  closeRailPersonalization: () => void;
}) {
  const railShortcuts = layout.shortcuts;
  const changeRailShortcuts = (shortcuts: readonly SidebarShortcutId[]) =>
    changeLayout({ shortcuts: [...shortcuts] });
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, [dialogRef]);
  return (
    <dialog
      ref={dialogRef}
      className="kova-sidebar-personalization"
      data-ui-reference="chatgpt-settings-dialog"
      aria-labelledby="sidebar-personalization-title"
      aria-describedby="sidebar-personalization-description"
      aria-modal="true"
      onCancel={(event) => {
        event.preventDefault();
        closeRailPersonalization();
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (
          event.clientX < bounds.left ||
          event.clientX > bounds.right ||
          event.clientY < bounds.top ||
          event.clientY > bounds.bottom
        )
          closeRailPersonalization();
      }}
    >
      <div className="kova-sidebar-personalization-heading">
        <h2 id="sidebar-personalization-title">Customize sidebar</h2>
        <Button
          variant="ghost"
          size="icon"
          type="button"
          aria-label="Close sidebar customization"
          onClick={closeRailPersonalization}
        >
          <X aria-hidden="true" />
        </Button>
      </div>
      <p id="sidebar-personalization-description">
        Make this space yours. Show the tools you use, choose a color, and adjust the width.
      </p>
      <fieldset>
        <legend>Navigation items</legend>
        {availableShortcuts.map((shortcut) => {
          const Icon = SHORTCUT_ICONS[shortcut.id];
          return (
            <label key={shortcut.id} className="kova-sidebar-shortcut-choice">
              <Icon aria-hidden="true" />
              <span>{shortcut.label}</span>
              <Switch
                aria-label={shortcut.label}
                checked={railShortcuts.includes(shortcut.id)}
                onCheckedChange={(checked) =>
                  changeRailShortcuts(
                    checked
                      ? [...railShortcuts, shortcut.id]
                      : railShortcuts.filter((id) => id !== shortcut.id),
                  )
                }
              />
            </label>
          );
        })}
      </fieldset>
      <fieldset className="kova-sidebar-order">
        <legend>Item order</legend>
        {railShortcuts.map((id, index) => {
          const item = availableShortcuts.find((entry) => entry.id === id);
          if (!item) return null;
          return (
            <div key={id}>
              <span>{item.label}</span>
              <button
                type="button"
                aria-label={`Move ${item.label} up`}
                disabled={index === 0}
                onClick={() => {
                  const next = [...railShortcuts];
                  [next[index - 1], next[index]] = [next[index], next[index - 1]];
                  changeRailShortcuts(next);
                }}
              >
                ↑
              </button>
              <button
                type="button"
                aria-label={`Move ${item.label} down`}
                disabled={index === railShortcuts.length - 1}
                onClick={() => {
                  const next = [...railShortcuts];
                  [next[index + 1], next[index]] = [next[index], next[index + 1]];
                  changeRailShortcuts(next);
                }}
              >
                ↓
              </button>
            </div>
          );
        })}
      </fieldset>
      <fieldset className="kova-sidebar-layout-controls">
        <legend>Layout & appearance</legend>
        <label>
          {t("Search chats")}
          <select
            aria-label="Search position"
            value={layout.searchPosition}
            onChange={(event) =>
              changeLayout({
                searchPosition: event.target.value as SidebarLayout["searchPosition"],
              })
            }
          >
            <option value="header">Header icon</option>
            <option value="navigation">Navigation item</option>
          </select>
        </label>
        <label>
          Sidebar width <span>{layout.width}px</span>
          <input
            aria-label="Sidebar width"
            type="range"
            min={240}
            max={420}
            step={1}
            value={layout.width}
            onChange={(event) => changeLayout({ width: Number(event.target.value) })}
          />
        </label>
        <label>
          Sidebar color{" "}
          <input
            aria-label="Sidebar color"
            type="color"
            value={layout.color === "default" ? "#171717" : layout.color}
            onChange={(event) => changeLayout({ color: event.target.value })}
          />
        </label>
        <button
          type="button"
          className="kova-sidebar-color-reset"
          onClick={() => changeLayout({ color: "default" })}
        >
          Use theme color
        </button>
        <label className="kova-sidebar-shortcut-choice">
          <span>{t("New chat")}</span>
          <Switch
            aria-label="Show New chat"
            checked={layout.newChat}
            onCheckedChange={(newChat) => changeLayout({ newChat })}
          />
        </label>
        <label className="kova-sidebar-shortcut-choice">
          <span>{t("Recent chats")}</span>
          <Switch
            aria-label="Show recent chats"
            checked={layout.recentChats}
            onCheckedChange={(recentChats) => changeLayout({ recentChats })}
          />
        </label>
      </fieldset>
      <p className="kova-sidebar-personalization-note">
        Saved for this account in this browser.
      </p>
      {railSaveError ? (
        <p role="alert" className="kova-sidebar-personalization-error">
          {railSaveError}
        </p>
      ) : null}
      <div className="kova-sidebar-personalization-actions">
        <Button
          variant="outline"
          type="button"
          onClick={() => changeLayout({ ...DEFAULT_SIDEBAR_LAYOUT })}
        >
          Reset to default
        </Button>
        <Button type="button" onClick={closeRailPersonalization}>
          Done
        </Button>
      </div>
    </dialog>
  );
}
