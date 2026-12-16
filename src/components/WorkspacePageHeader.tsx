import { useContext, type ReactNode } from "react";
import { WorkspacePageUtilities } from "@/components/WorkspacePageUtilities";
import { cn } from "@/lib/utils";
import type { LucideIcon } from "lucide-react";

export function WorkspacePageHeader({
  icon: Icon,
  iconAfterTitle = false,
  title,
  description,
  actions,
  meta,
  titleId,
  reference = "chatgpt.page.header",
}: {
  icon?: LucideIcon;
  iconAfterTitle?: boolean;
  title: string;
  description: string;
  actions?: ReactNode;
  meta?: ReactNode;
  titleId?: string;
  reference?: string;
}) {
  const utilities = useContext(WorkspacePageUtilities);
  const heading = (
    <h1 id={titleId} className="kova-page-title">
      {title}
    </h1>
  );
  const icon = Icon ? (
    <span
      className={cn(
        "kova-page-icon grid h-6 w-6 shrink-0 place-items-center text-muted-foreground",
        !iconAfterTitle && "mt-1",
      )}
      aria-hidden="true"
    >
      <Icon className="h-5 w-5" />
    </span>
  ) : null;
  return (
    <header className="kova-page-header" aria-labelledby={titleId} data-ui-reference={reference}>
      <div className="kova-page-identity flex min-w-0 flex-1 min-[641px]:basis-80 items-start gap-3">
        {iconAfterTitle ? null : icon}
        <div className="min-w-0">
          {iconAfterTitle && icon ? (
            <div className="flex min-w-0 items-center gap-2">
              {heading}
              {icon}
            </div>
          ) : (
            heading
          )}
          <p className="kova-page-description">{description}</p>
          {meta ? <div className="mt-1 text-xs text-muted-foreground">{meta}</div> : null}
        </div>
      </div>
      {actions || utilities ? (
        <div className="kova-page-actions ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-2">
          {actions}
          {utilities}
        </div>
      ) : null}
    </header>
  );
}
