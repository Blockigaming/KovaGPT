import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import {
  parseAccountDeletionStatus,
  requestAccountDeletion,
  type AccountDeletionStatus,
} from "@/lib/account-deletion-client";

type Result = AccountDeletionStatus | { state: "unknown" };

/** Only shown after the authenticated status endpoint advertises availability.
 * The parent keys this to the exact owner and unmounts it on a scope change. */
export function ImmediateAccountDeletion({
  ownerId,
  disabled,
  onStatus,
}: {
  ownerId: string;
  disabled: boolean;
  onStatus: (result: Result) => void;
}) {
  const [open, setOpen] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  async function submit() {
    if (!open || disabled || confirmation !== "DELETE NOW" || request.current) return;
    const lifetime = new AbortController();
    request.current = lifetime;
    setBusy(true);
    setError("");
    try {
      const response = await requestAccountDeletion(ownerId, "POST", lifetime.signal);
      const body = await response.json().catch(() => null);
      if (lifetime.signal.aborted) return;
      if (response.status === 403 && body?.code === "recent_authentication_required") {
        setError("Sign out and sign back in to this same account, then return here to confirm.");
        return;
      }
      if (response.status === 202 && body?.accountId === ownerId) {
        const result = parseAccountDeletionStatus(body);
        if (result?.state === "finalizing") {
          setOpen(false);
          setConfirmation("");
          onStatus(result);
          toast.success(
            "Immediate deletion requested. Cleanup is pending and cannot be recovered.",
          );
          return;
        }
      }
      toast.error("Deletion was not confirmed. Check account deletion status before retrying.");
      onStatus({ state: "unknown" });
    } catch {
      if (!lifetime.signal.aborted) {
        toast.error("Deletion status could not be verified. Check account status before retrying.");
        onStatus({ state: "unknown" });
      }
    } finally {
      if (!lifetime.signal.aborted && request.current === lifetime) {
        request.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <>
      <div className="kova-settings-reference-row flex flex-wrap items-start justify-between gap-3 py-4">
        <div className="min-w-0 flex-1 basis-48">
          <div className="text-sm font-medium text-destructive">Delete account immediately</div>
          <p className="mt-1 text-xs text-muted-foreground">
            Start irreversible cleanup without the 30-day recovery period. Requires a recent
            sign-in.
          </p>
        </div>
        <Button variant="destructive" size="sm" disabled={disabled} onClick={() => setOpen(true)}>
          Delete immediately
        </Button>
      </div>
      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          if (request.current) return;
          setOpen(next);
          if (!next) {
            setConfirmation("");
            setError("");
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Start permanent account deletion now?</AlertDialogTitle>
            <AlertDialogDescription>
              This skips the 30-day recovery option. Cleanup may take time and you cannot recover
              the account once the request is accepted. Some legally required records may be
              retained. Apple subscriptions must be canceled separately in{" "}
              <a
                href="https://apps.apple.com/account/subscriptions/"
                target="_blank"
                rel="noopener noreferrer"
                className="underline underline-offset-2"
              >
                Apple subscription settings
              </a>
              . Type DELETE NOW to confirm.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Input
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
            disabled={busy || disabled}
            placeholder="Type DELETE NOW"
            aria-label="Type DELETE NOW to confirm"
            autoComplete="off"
          />
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={busy || disabled || confirmation !== "DELETE NOW"}
              onClick={() => void submit()}
            >
              {busy ? "Requesting…" : "Confirm immediate deletion"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
