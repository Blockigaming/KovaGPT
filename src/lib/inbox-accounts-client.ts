import { listInboxAccounts } from "@/lib/inbox.functions";
import type { InboxAccount } from "@/lib/inbox-model";
import { batchSameTurnReads } from "@/lib/same-turn-reads.mjs";

const readInboxAccounts = batchSameTurnReads((owner: string) =>
  listInboxAccounts({ data: { owner } }),
);

// Load mailbox RPCs and polling only after a signed-in owner is known.
// The RPC retains the global auth middleware and server-side owner checks.
export function watchInboxAccounts(
  owner: string,
  signal: AbortSignal,
  publish: (accounts: InboxAccount[], error: boolean) => void,
) {
  if (signal.aborted) return;
  let revision = 0;
  const refresh = async () => {
    const request = ++revision;
    try {
      const accounts = await readInboxAccounts(owner);
      if (!signal.aborted && request === revision)
        publish(Array.isArray(accounts) ? accounts : [], false);
    } catch {
      if (!signal.aborted && request === revision) publish([], true);
    }
  };
  void refresh();
  const timer = window.setInterval(() => {
    if (document.visibilityState === "visible") void refresh();
  }, 60_000);
  window.addEventListener("focus", refresh, { signal });
  signal.addEventListener("abort", () => window.clearInterval(timer), { once: true });
}
