import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import {
  BILLING_PREFERENCES,
  ORGANIZATION_SIZES,
  enterpriseRequestSchema,
} from "@/lib/enterprise-request";

const fields = [
  { name: "contactName", label: "Your name", autoComplete: "name", maxLength: 120 },
  { name: "email", label: "Work email", autoComplete: "email", type: "email", maxLength: 254 },
  { name: "organizationName", label: "Company name", autoComplete: "organization", maxLength: 160 },
  { name: "website", label: "Company website", autoComplete: "url", maxLength: 253 },
] as const;
const details = [
  { name: "useCases", label: "Intended use cases", limit: 3000, required: true },
  { name: "expectedUsage", label: "Expected usage", limit: 1800 },
  { name: "requestedCapabilities", label: "Requested capabilities", limit: 1800 },
  {
    name: "securityRequirements",
    label: "Security, compliance, and SSO requirements",
    limit: 1800,
  },
  { name: "customization", label: "Additional customization requests", limit: 1800 },
] as const;

export function EnterpriseContactDialog({
  open,
  onOpenChange,
  layout,
}: {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  layout?: "pricing";
}) {
  const fieldPrefix = useId();
  const opener = useRef<HTMLElement | null>(null);
  const request = useRef<AbortController | null>(null);
  const [organizationSize, setOrganizationSize] = useState("");
  const [requestId, setRequestId] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) return;
    request.current?.abort();
    request.current = null;
    setOrganizationSize("");
    setRequestId("");
    setError("");
    setSubmitting(false);
  }, [open]);
  useEffect(() => () => request.current?.abort(), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (request.current) return;
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const input = enterpriseRequestSchema.safeParse({
      ...fields,
      requestedSeats: Number(fields.requestedSeats),
    });
    if (!input.success) {
      setError(
        input.error.issues[0]?.path[0] === "website"
          ? "Enter a valid company website."
          : "Check the required fields and try again. Describe the intended use in at least 10 characters.",
      );
      return;
    }

    const controller = new AbortController();
    request.current = controller;
    setError("");
    setSubmitting(true);
    try {
      const reply = await fetch("/api/public/enterprise-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input.data),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
      });
      const body = await reply.json();
      if (controller.signal.aborted) return;
      if (reply.ok && typeof body.requestId === "string") setRequestId(body.requestId);
      else setError(typeof body.error === "string" ? body.error : "We could not save the request.");
    } catch {
      if (!controller.signal.aborted)
        setError("We could not confirm submission. Try again using the same details.");
    } finally {
      if (request.current === controller) {
        request.current = null;
        setSubmitting(false);
      }
    }
  }

  const id = (name: string) => `${fieldPrefix}-${name}`;
  const selectClass = "min-h-11 w-full rounded-xl border border-input bg-background px-3";
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-pricing-enterprise-dialog={layout === "pricing" ? "" : undefined}
        className="max-h-[90dvh] max-w-xl overflow-y-auto rounded-[28px] border-border/70 p-5 shadow-2xl sm:p-7"
        onOpenAutoFocus={() => {
          opener.current =
            document.activeElement instanceof HTMLElement ? document.activeElement : null;
        }}
        onCloseAutoFocus={(event) => {
          if (!opener.current?.isConnected) return;
          event.preventDefault();
          opener.current.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle className="text-2xl tracking-tight">
            Build your Kova Enterprise workspace
          </DialogTitle>
          <DialogDescription>
            Tell us about your organization and the subscription you need.
          </DialogDescription>
        </DialogHeader>
        {requestId ? (
          <div className="space-y-4 text-sm">
            <div role="status" className="space-y-2">
              <p className="font-medium">Your Enterprise request was received.</p>
              <p className="break-all text-muted-foreground">Request ID {requestId}</p>
              <p className="text-muted-foreground">
                Keep this ID for your records. The sales team will review your request before any
                subscription or payment is arranged.
              </p>
            </div>
            <DialogFooter>
              <Button type="button" onClick={() => onOpenChange(false)}>
                Done
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4 text-sm">
            <div className="grid gap-3 sm:grid-cols-2">
              {fields.map((field) => (
                <div key={field.name} className="min-w-0 space-y-1.5">
                  <Label htmlFor={id(field.name)}>{field.label}</Label>
                  <Input
                    id={id(field.name)}
                    name={field.name}
                    type={"type" in field ? field.type : "text"}
                    required
                    autoComplete={field.autoComplete}
                    maxLength={field.maxLength}
                    className="h-11 rounded-xl"
                  />
                </div>
              ))}
              <div className="space-y-1.5">
                <Label htmlFor={id("organizationSize")}>Organization size</Label>
                <Select
                  name="organizationSize"
                  required
                  value={organizationSize}
                  onValueChange={(value) =>
                    setOrganizationSize(value === "choose-size" ? "" : value)
                  }
                >
                  <SelectTrigger id={id("organizationSize")} className="min-h-11 w-full">
                    <SelectValue placeholder="Select a range" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="choose-size">Select a range</SelectItem>
                    {ORGANIZATION_SIZES.map((size) => (
                      <SelectItem key={size} value={size}>
                        {size}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={id("requestedSeats")}>Requested seats</Label>
                <Input
                  id={id("requestedSeats")}
                  name="requestedSeats"
                  required
                  type="number"
                  min={1}
                  max={100000}
                  className="h-11 rounded-xl"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={id("billingPreference")}>Preferred billing</Label>
                <select
                  id={id("billingPreference")}
                  name="billingPreference"
                  required
                  className={selectClass}
                  defaultValue=""
                >
                  <option value="" disabled>
                    Select an arrangement
                  </option>
                  {BILLING_PREFERENCES.map((value) => (
                    <option key={value} value={value}>
                      {value === "monthly" ? "Monthly" : value === "annual" ? "Annual" : "Flexible"}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={id("estimatedBudget")}>
                  Estimated budget <span className="text-muted-foreground">(optional)</span>
                </Label>
                <Input
                  id={id("estimatedBudget")}
                  name="estimatedBudget"
                  maxLength={180}
                  className="h-11 rounded-xl"
                  placeholder="Include currency and period"
                />
              </div>
            </div>
            {details.map((field) => {
              const required = "required" in field;
              return (
                <div key={field.name} className="space-y-1.5">
                  <Label htmlFor={id(field.name)}>
                    {field.label}{" "}
                    {!required && <span className="text-muted-foreground">(optional)</span>}
                  </Label>
                  <Textarea
                    id={id(field.name)}
                    name={field.name}
                    required={required}
                    minLength={required ? 10 : undefined}
                    maxLength={field.limit}
                    rows={2}
                    className="rounded-xl"
                  />
                </div>
              );
            })}
            <div hidden aria-hidden="true">
              <label htmlFor={id("addressLine2")}>Address line 2</label>
              <input id={id("addressLine2")} name="addressLine2" autoComplete="off" tabIndex={-1} />
            </div>
            {error && (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            )}
            <DialogFooter>
              <Button
                className="rounded-full px-5"
                type="button"
                variant="ghost"
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </Button>
              <Button className="rounded-full px-5" type="submit" disabled={submitting}>
                {submitting ? "Submitting…" : "Submit request"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
