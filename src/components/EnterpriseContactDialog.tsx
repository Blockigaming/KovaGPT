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
import { useEffect, useRef, useState } from "react";
import { fetchJsonWithTimeout } from "@/lib/fetch-with-timeout";

type InquiryStatus = "idle" | "sending" | "accepted" | "rejected" | "uncertain";

export function EnterpriseContactDialog({
  open,
  onOpenChange,
  layout,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  layout?: "pricing";
}) {
  const openerRef = useRef<HTMLElement | null>(null);
  const [company, setCompany] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [teamSize, setTeamSize] = useState("");
  const [needs, setNeeds] = useState("");
  const [status, setStatus] = useState<InquiryStatus>("idle");
  const [feedback, setFeedback] = useState("");
  const [website, setWebsite] = useState("");
  const mounted = useRef(false);
  const inFlight = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (
      inFlight.current ||
      status === "accepted" ||
      status === "uncertain" ||
      !name.trim() ||
      !email.trim() ||
      !company.trim() ||
      !teamSize ||
      !needs.trim()
    ) {
      return;
    }
    inFlight.current = true;
    setStatus("sending");
    setFeedback("Sending your inquiry…");
    try {
      const { response, body } = await fetchJsonWithTimeout<{ success?: unknown }>(
        "/api/public/help-submit",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            variant: "enterprise",
            name: name.trim(),
            email: email.trim(),
            company: company.trim(),
            teamSize,
            topic: "Enterprise subscription",
            message: needs.trim(),
            website,
          }),
        },
        20_000,
      );
      if (!mounted.current) return;
      if (response.ok && body?.success === true) {
        setStatus("accepted");
        setFeedback("Your inquiry was accepted for delivery. We’ll reply to your work email.");
      } else if (response.status >= 400 && response.status < 500) {
        setStatus("rejected");
        setFeedback(
          response.status === 429
            ? "Too many requests. Wait before sending again."
            : "Your inquiry was not accepted. Check your details and try again.",
        );
      } else {
        setStatus("uncertain");
        setFeedback(
          "We couldn’t confirm acceptance. Check for a reply before sending another inquiry.",
        );
      }
    } catch {
      if (!mounted.current) return;
      setStatus("uncertain");
      setFeedback(
        "The connection ended before acceptance could be confirmed. Check for a reply before sending again.",
      );
    } finally {
      inFlight.current = false;
    }
  };

  const reset = () => {
    setCompany("");
    setName("");
    setEmail("");
    setTeamSize("");
    setNeeds("");
    setWebsite("");
    setFeedback("");
    setStatus("idle");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-xl rounded-[28px] border-border/70 p-7 shadow-2xl"
        data-pricing-enterprise-dialog={layout === "pricing" ? "" : undefined}
        onOpenAutoFocus={() => {
          openerRef.current =
            document.activeElement instanceof HTMLElement ? document.activeElement : null;
        }}
        onCloseAutoFocus={(event) => {
          if (openerRef.current?.isConnected) {
            event.preventDefault();
            openerRef.current.focus();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle className="text-2xl tracking-tight">
            Build your Kova Enterprise workspace
          </DialogTitle>
          <DialogDescription>
            Send your organization’s requirements directly to KovaGPT. We’ll use your work email to
            respond. This does not start a subscription or charge you.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-3 text-sm">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="enterprise-name">Your name</Label>
              <Input
                id="enterprise-name"
                maxLength={120}
                autoComplete="name"
                className="h-11 rounded-xl"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="enterprise-email">Work email</Label>
              <Input
                id="enterprise-email"
                maxLength={254}
                type="email"
                autoComplete="email"
                required
                className="h-11 rounded-xl"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="enterprise-company">Company</Label>
              <Input
                id="enterprise-company"
                maxLength={200}
                autoComplete="organization"
                required
                className="h-11 rounded-xl"
                value={company}
                onChange={(e) => setCompany(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="enterprise-team-size">Team size</Label>
              <Select
                required
                value={teamSize}
                onValueChange={(value) =>
                  setTeamSize(value === "__choose_team_size__" ? "" : value)
                }
              >
                <SelectTrigger id="enterprise-team-size" className="min-h-11 w-full">
                  <SelectValue placeholder="Select a range" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__choose_team_size__">Select a range</SelectItem>
                  <SelectItem value="1">1</SelectItem>
                  <SelectItem value="2-49">2-49</SelectItem>
                  <SelectItem value="50-249">50-249</SelectItem>
                  <SelectItem value="250-999">250-999</SelectItem>
                  <SelectItem value="1000+">1,000+</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="enterprise-needs">What are you looking for?</Label>
            <Textarea
              id="enterprise-needs"
              maxLength={4000}
              required
              className="min-h-32 rounded-xl"
              placeholder="Use cases, volume, integrations, and security needs"
              rows={5}
              value={needs}
              onChange={(e) => setNeeds(e.target.value)}
            />
          </div>
          <input
            type="text"
            tabIndex={-1}
            autoComplete="off"
            value={website}
            onChange={(event) => setWebsite(event.target.value)}
            className="absolute -left-[9999px] size-px"
            aria-hidden="true"
          />
          {feedback && (
            <p
              className="text-sm text-muted-foreground"
              role={status === "rejected" || status === "uncertain" ? "alert" : "status"}
              aria-live="polite"
            >
              {feedback}
            </p>
          )}
          <DialogFooter className="pt-1">
            <Button
              className="rounded-full px-5"
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            {status === "accepted" ? (
              <Button className="rounded-full px-5" type="button" onClick={reset}>
                Send another inquiry
              </Button>
            ) : (
              <Button
                className="rounded-full px-5"
                type="submit"
                disabled={status === "sending" || status === "uncertain"}
              >
                {status === "sending" ? "Sending…" : "Contact sales"}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
