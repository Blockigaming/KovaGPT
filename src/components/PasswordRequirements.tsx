import { Check, X } from "lucide-react";
import { passwordRules } from "@/lib/new-password.mjs";
export function PasswordRequirements({
  id,
  value,
  min = 6,
}: {
  id: string;
  value: string;
  min?: number;
}) {
  return (
    <ul id={id} aria-live="polite" className="mt-3 space-y-1.5 px-1 text-sm">
      {passwordRules(value, min).map(({ label, met }) => {
        const Icon = met ? Check : X;
        return (
          <li
            key={label}
            className={
              "flex items-center gap-2 " +
              (met ? "text-green-700 dark:text-green-400" : "text-muted-foreground")
            }
          >
            <Icon aria-hidden="true" className="size-4 shrink-0" />
            <span>
              <span className="sr-only">{met ? "Met: " : "Missing: "}</span>
              {label}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
