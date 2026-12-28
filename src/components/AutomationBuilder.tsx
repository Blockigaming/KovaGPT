import {
  TASK_REPEAT_LABEL,
  minimumTaskMinutes,
  taskRepeatLabel,
  TASK_REPEATS,
  taskRepeatAllowed,
} from "@/lib/scheduled-task-policy.mjs";
import type { BillingTier } from "@/lib/billing-plans";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useMemo, useState } from "react";
import { formatDisplayDateTime, type TimeFormatPreference } from "@/lib/time-format";
import { ArrowLeft, ArrowRight, Check, WandSparkles } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export type AutomationDraft = {
  title: string;
  prompt: string;
  localTime: string;
  repeat: import("@/lib/scheduled-task-policy.mjs").TaskRepeat;
};
export function AutomationBuilder({
  open,
  onOpenChange,
  onCreate,
  tier = "free",
  timeFormat = "system",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreate: (draft: AutomationDraft) => Promise<void>;
  tier?: BillingTier;
  timeFormat?: TimeFormatPreference;
}) {
  const [step, setStep] = useState(0);
  const [title, setTitle] = useState("");
  const [instruction, setInstruction] = useState("");
  const [conditions, setConditions] = useState("");
  const [localTime, setLocalTime] = useState("");
  // Format wall-clock fields without resolving DST before the editor chooses the zone.
  const runAt = localTime ? localTime + "Z" : "";
  const [repeat, setRepeat] = useState<AutomationDraft["repeat"]>("none");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const prompt = useMemo(
    () =>
      `${instruction.trim()}${conditions.trim() ? `\n\nOnly complete this task when: ${conditions.trim()}` : ""}`,
    [conditions, instruction],
  );
  const valid =
    step === 0
      ? Boolean(title.trim() && instruction.trim())
      : Boolean(runAt) && taskRepeatAllowed(tier, repeat);
  const summary = `${taskRepeatLabel(repeat)}, starting ${runAt ? formatDisplayDateTime(runAt, timeFormat, { timeZone: "UTC" }) : "when selected"}. KovaGPT will ${instruction.trim() || "perform the task"} and save the truthful result or failure in Task history.`;
  const reset = () => {
    setStep(0);
    setTitle("");
    setInstruction("");
    setConditions("");
    setLocalTime("");
    setRepeat("none");
    setError(null);
  };
  const submit = async () => {
    setCreating(true);
    setError(null);
    try {
      await onCreate({ title: title.trim(), prompt, localTime, repeat });
      reset();
      onOpenChange(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Automation could not be created");
    } finally {
      setCreating(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-ui-reference="chatgpt.tasks.automation-builder" className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <WandSparkles className="h-5 w-5" /> Automation Builder
          </DialogTitle>
          <DialogDescription>
            Build a scheduled workflow using capabilities supported by Scheduled Tasks.
          </DialogDescription>
        </DialogHeader>
        <div className="mb-1 flex gap-1" aria-label={`Step ${step + 1} of 3`}>
          {[0, 1, 2].map((value) => (
            <span
              key={value}
              className={`h-1.5 flex-1 rounded-full ${value <= step ? "bg-primary" : "bg-muted"}`}
            />
          ))}
        </div>
        {step === 0 && (
          <div className="space-y-4">
            <label className="block text-sm font-medium">
              Automation name
              <Input
                autoFocus
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                maxLength={200}
                className="mt-1.5"
                placeholder="Weekly project briefing"
              />
            </label>
            <label className="block text-sm font-medium">
              Action
              <Textarea
                value={instruction}
                onChange={(event) => setInstruction(event.target.value)}
                maxLength={3500}
                className="mt-1.5 min-h-28"
                placeholder="Summarize the progress and open questions in my project notes."
              />
            </label>
            <label className="block text-sm font-medium">
              Condition <span className="font-normal text-muted-foreground">(optional)</span>
              <Input
                value={conditions}
                onChange={(event) => setConditions(event.target.value)}
                maxLength={400}
                className="mt-1.5"
                placeholder="there are new notes since the prior run"
              />
            </label>
            <div className="rounded-xl bg-muted/60 p-3 text-sm">
              <strong>Source:</strong> task instruction and the context available to the
              scheduled-task runner. Connectors are not added automatically.
            </div>
          </div>
        )}
        {step === 1 && (
          <div className="space-y-4">
            <label className="block text-sm font-medium">
              Start date and time
              <Input
                autoFocus
                type="datetime-local"
                value={localTime}
                onChange={(event) => setLocalTime(event.target.value)}
                className="mt-1.5"
              />
            </label>
            <label className="block text-sm font-medium">
              Recurrence
              <Select
                value={repeat.startsWith("minutes_") ? "custom" : repeat}
                onValueChange={(value) =>
                  setRepeat(
                    value === "custom"
                      ? `minutes_${minimumTaskMinutes(tier)}`
                      : (value as AutomationDraft["repeat"]),
                  )
                }
              >
                <SelectTrigger aria-label="Recurrence" className="mt-1.5 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent
                  nativeScroll
                  style={{ maxHeight: "var(--radix-select-content-available-height)" }}
                >
                  {TASK_REPEATS.filter(
                    (value) => taskRepeatAllowed(tier, value) || value === repeat,
                  ).map((value) => (
                    <SelectItem
                      key={value}
                      value={value}
                      disabled={!taskRepeatAllowed(tier, value)}
                    >
                      {TASK_REPEAT_LABEL[value]}
                    </SelectItem>
                  ))}
                  <SelectItem value="custom">Custom interval</SelectItem>
                </SelectContent>
              </Select>
            </label>
            {repeat.startsWith("minutes_") && (
              <label className="block text-sm">
                Repeat every (minutes)
                <Input
                  type="number"
                  inputMode="numeric"
                  step={1}
                  min={minimumTaskMinutes(tier)}
                  max={999999999}
                  aria-label="Repeat every (minutes)"
                  aria-invalid={!taskRepeatAllowed(tier, repeat)}
                  value={repeat.slice(8)}
                  onChange={(event) => setRepeat(`minutes_${event.target.value}`)}
                />
                <span className="text-muted-foreground">
                  Minimum {minimumTaskMinutes(tier)} minutes. Count from the start time you choose.
                </span>
              </label>
            )}
            <div className="rounded-xl border border-border p-3 text-sm">
              <strong>Destination:</strong> Scheduled Task history. A completed result is never
              claimed until the runner records it.
            </div>
          </div>
        )}
        {step === 2 && (
          <div className="space-y-3">
            <h3 className="font-semibold">Review automation</h3>
            <div className="rounded-xl border border-border p-4">
              <div className="font-medium">{title}</div>
              <p className="mt-2 text-sm text-muted-foreground">{summary}</p>
              {conditions.trim() && (
                <p className="mt-2 text-sm">
                  <strong>Condition:</strong> {conditions}
                </p>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              You can pause, resume, retry, or delete this automation from Scheduled Tasks.
            </p>
          </div>
        )}
        {error && (
          <div role="alert" className="rounded-xl bg-destructive/10 p-3 text-sm text-destructive">
            {error}
          </div>
        )}
        <div className="mt-2 flex justify-between gap-3">
          <Button
            variant="ghost"
            type="button"
            onClick={() => (step === 0 ? onOpenChange(false) : setStep((value) => value - 1))}
          >
            {step > 0 && <ArrowLeft className="h-4 w-4" />}
            {step === 0 ? "Cancel" : "Back"}
          </Button>
          {step < 2 ? (
            <Button
              variant="default"
              type="button"
              disabled={!valid}
              onClick={() => setStep((value) => value + 1)}
            >
              Continue <ArrowRight className="h-4 w-4" />
            </Button>
          ) : (
            <Button variant="default" type="button" disabled={creating || !valid} onClick={submit}>
              <Check className="h-4 w-4" />
              {creating ? "Creating…" : "Create automation"}
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
