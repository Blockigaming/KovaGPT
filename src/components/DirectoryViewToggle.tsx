import { Grid2X2, List } from "lucide-react";

type View = "list" | "grid";

/** Shared by the loaded directories and their inert loading surfaces. */
export function DirectoryViewToggle({
  view,
  onChange,
  label,
  gridFirst = false,
}: {
  view: View;
  onChange?: (view: View) => void;
  label: string;
  gridFirst?: boolean;
}) {
  const views: View[] = gridFirst ? ["grid", "list"] : ["list", "grid"];
  return (
    <div className="kova-file-view-toggle" role="group" aria-label={label}>
      {views.map((value) => {
        const Icon = value === "grid" ? Grid2X2 : List;
        return (
          <button
            key={value}
            type="button"
            className={`kova-icon-button min-h-11 min-w-11 ${view === value ? "bg-[var(--surface-selected)]" : ""}`}
            onClick={onChange ? () => onChange(value) : undefined}
            tabIndex={onChange ? undefined : -1}
            aria-label={value === "grid" ? "Grid view" : "List view"}
            aria-pressed={view === value}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}
