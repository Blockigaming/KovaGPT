import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { AlertCircle, X } from "lucide-react";
import {
  readUsageAlerts,
  updateUsageAlerts,
  type UsageAlertSettings,
} from "@/lib/usage-alerts.functions";
import { getMyPlanUsage, type PlanUsageDto } from "@/utils/usage.functions";
import { DAILY_IMAGE_LIMIT_BY_TIER, DAILY_UPLOAD_LIMIT_BY_TIER } from "@/lib/modes";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";

const CHANGED = "kova:usage-alerts-changed";

function validAlertSettings(
  value: UsageAlertSettings | null | undefined,
): value is UsageAlertSettings {
  return Boolean(
    value &&
      typeof value.warningEnabled === "boolean" &&
      Number.isInteger(value.warningPercent) &&
      value.warningPercent >= 1 &&
      value.warningPercent <= 99 &&
      typeof value.limitEnabled === "boolean" &&
      Array.isArray(value.dismissed) &&
      value.dismissed.every((key) => typeof key === "string"),
  );
}

function validUsage(value: PlanUsageDto | null | undefined): value is PlanUsageDto {
  return Boolean(
    value &&
      ["free", "plus", "pro"].includes(value.tier) &&
      Array.isArray(value.windows) &&
      value.windows.every(
        (window) =>
          window &&
          typeof window.id === "string" &&
          typeof window.start === "string" &&
          (window.costPercentUsed === null ||
            (Number.isFinite(window.costPercentUsed) &&
              window.costPercentUsed >= 0 &&
              window.costPercentUsed <= 100)),
      ),
  );
}
type Meter = { id: string; label: string; percent: number; window: string; detail: string };
function meters(usage: PlanUsageDto): Meter[] {
  const values: Meter[] = usage.windows.flatMap((window) =>
    window.costPercentUsed === null
      ? []
      : [
          {
            id: window.id,
            label:
              window.id === "five_hour"
                ? "5-hour chat usage"
                : window.id === "weekly"
                  ? "Weekly chat usage"
                  : "Daily chat usage",
            percent: window.costPercentUsed,
            window: window.start,
            detail: window.costPercentUsed + "% used",
          },
        ],
  );
  const day = new Date().toISOString().slice(0, 10);
  for (const [id, label, count, cap] of [
    ["images", "Daily image usage", usage.images, DAILY_IMAGE_LIMIT_BY_TIER[usage.tier]],
    ["uploads", "Daily upload usage", usage.uploads, DAILY_UPLOAD_LIMIT_BY_TIER[usage.tier]],
  ] as const) {
    if (typeof count !== "number" || !Number.isFinite(count) || count < 0) continue;
    if (!Number.isFinite(cap) || cap <= 0) continue;
    const percent = Math.min(100, Math.floor((count * 100) / cap));
    values.push({
      id,
      label,
      percent,
      window: day,
      detail: count + " of " + cap + " used (" + percent + "%)",
    });
  }
  return values;
}

export function UsageAlerts({ ownerId, activity }: { ownerId: string; activity: number }) {
  const read = useServerFn(readUsageAlerts);
  const update = useServerFn(updateUsageAlerts);
  const usageRead = useServerFn(getMyPlanUsage);
  const [snapshot, setSnapshot] = useState<{
    settings: UsageAlertSettings;
    usage: PlanUsageDto;
  } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const generation = useRef(0);
  const mutation = useRef(false);
  const refresh = useCallback(async () => {
    if (mutation.current) return;
    const ticket = ++generation.current;
    try {
      const [settings, usage] = await Promise.all([
        read({ data: { ownerId } }),
        usageRead({ data: { ownerId } }),
      ]);
      if (ticket === generation.current && !mutation.current) {
        setSnapshot(validAlertSettings(settings) && validUsage(usage) ? { settings, usage } : null);
      }
    } catch {
      if (ticket === generation.current && !mutation.current) setSnapshot(null);
    }
  }, [ownerId, read, usageRead]);
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 60_000);
    const visible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    window.addEventListener("focus", visible);
    window.addEventListener(CHANGED, visible);
    document.addEventListener("visibilitychange", visible);
    return () => {
      generation.current++;
      window.clearInterval(timer);
      window.removeEventListener("focus", visible);
      window.removeEventListener(CHANGED, visible);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [refresh, activity]);
  if (!snapshot) return null;
  const { settings, usage } = snapshot;
  const alerts = meters(usage).flatMap((meter) => {
    const threshold =
      meter.percent >= 100 && settings.limitEnabled
        ? 100
        : settings.warningEnabled && meter.percent >= settings.warningPercent
          ? settings.warningPercent
          : null;
    if (threshold === null) return [];
    const key = [usage.tier, meter.id, meter.window, threshold].join(":");
    return settings.dismissed.includes(key) ? [] : [{ ...meter, key }];
  });
  if (!alerts.length) return null;
  const dismiss = async (key: string) => {
    if (mutation.current) return;
    mutation.current = true;
    const ticket = ++generation.current;
    setBusy(true);
    setError("");
    try {
      const next = await update({ data: { ownerId, change: { kind: "dismiss", key } } });
      if (!validAlertSettings(next)) throw new Error("Usage alert preferences were not verified.");
      if (ticket === generation.current)
        setSnapshot((previous) => (previous ? { ...previous, settings: next } : previous));
    } catch {
      if (ticket === generation.current) setError("Dismissal could not be saved. Try again.");
    } finally {
      mutation.current = false;
      setBusy(false);
      void refresh();
    }
  };
  return (
    <div className="mx-auto w-full max-w-3xl shrink-0 px-3 py-1" aria-label="Usage alerts">
      {alerts.map((alert) => (
        <div
          key={alert.key}
          role="status"
          className="mb-1 flex items-center gap-3 rounded-2xl bg-muted px-3 py-2 text-sm"
        >
          <AlertCircle aria-hidden="true" className="h-5 w-5 shrink-0" />
          <div className="min-w-0 flex-1">
            <span className="font-medium">
              {alert.label}: {alert.detail}
            </span>
            <p className="text-xs text-muted-foreground">
              {alert.percent >= 100
                ? "You have reached this allowance."
                : "You are approaching this allowance."}
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            aria-label={"Dismiss " + alert.label + " alert"}
            onClick={() => void dismiss(alert.key)}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full hover:bg-accent"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ))}
      {error && (
        <p role="alert" className="text-xs text-muted-foreground">
          {error}
        </p>
      )}
    </div>
  );
}

export function UsageAlertPreferences({ ownerId }: { ownerId: string }) {
  const read = useServerFn(readUsageAlerts);
  const update = useServerFn(updateUsageAlerts);
  const [settings, setSettings] = useState<UsageAlertSettings | null>(null);
  const [percent, setPercent] = useState("80");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const mounted = useRef(false);
  const reload = useCallback(async () => {
    setError("");
    try {
      const next = await read({ data: { ownerId } });
      if (!validAlertSettings(next)) throw new Error("Usage alert preferences were not verified.");
      if (mounted.current) {
        setSettings(next);
        setPercent(String(next.warningPercent));
      }
    } catch {
      if (mounted.current) setError("Usage alert preferences could not be loaded.");
    }
  }, [ownerId, read]);
  useEffect(() => {
    mounted.current = true;
    void reload();
    return () => {
      mounted.current = false;
    };
  }, [reload]);
  const save = async () => {
    if (
      !settings ||
      busy ||
      !/^[0-9]+$/.test(percent) ||
      Number(percent) < 1 ||
      Number(percent) > 99
    )
      return;
    setBusy(true);
    setError("");
    try {
      const next = await update({
        data: {
          ownerId,
          change: {
            kind: "preferences",
            warningEnabled: settings.warningEnabled,
            warningPercent: Number(percent),
            limitEnabled: settings.limitEnabled,
          },
        },
      });
      if (!validAlertSettings(next)) throw new Error("Usage alert preferences were not verified.");
      if (mounted.current) {
        setSettings(next);
        window.dispatchEvent(new Event(CHANGED));
      }
    } catch {
      if (mounted.current) setError("Changes could not be saved. Try again.");
    } finally {
      if (mounted.current) setBusy(false);
    }
  };
  return (
    <section className="kova-settings-section space-y-3">
      <h3>Usage alerts</h3>
      <p className="text-xs text-muted-foreground">
        Alerts appear in chat and dismissals sync across your devices for the current usage window.
      </p>
      {!settings ? (
        <Button
          variant="secondary"
          className="kova-settings-action-pill"
          onClick={() => void reload()}
        >
          Reload usage alerts
        </Button>
      ) : (
        <>
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="usage-warning">Approaching a limit</label>
            <Switch
              id="usage-warning"
              checked={settings.warningEnabled}
              disabled={busy}
              onCheckedChange={(warningEnabled) => setSettings({ ...settings, warningEnabled })}
            />
          </div>
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="usage-warning-percent">Warning at (%)</label>
            <Input
              id="usage-warning-percent"
              type="number"
              min={1}
              max={99}
              step={1}
              value={percent}
              disabled={busy || !settings.warningEnabled}
              onChange={(event) => setPercent(event.target.value)}
              className="w-24"
            />
          </div>
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="usage-limit">Limit reached (100%)</label>
            <Switch
              id="usage-limit"
              checked={settings.limitEnabled}
              disabled={busy}
              onCheckedChange={(limitEnabled) => setSettings({ ...settings, limitEnabled })}
            />
          </div>
          <Button
            variant="secondary"
            className="kova-settings-action-pill"
            disabled={
              busy || !/^[0-9]+$/.test(percent) || Number(percent) < 1 || Number(percent) > 99
            }
            onClick={() => void save()}
          >
            {busy ? "Saving…" : "Save usage alerts"}
          </Button>
        </>
      )}
      {error && (
        <p role="alert" className="text-xs text-muted-foreground">
          {error}
        </p>
      )}
    </section>
  );
}
