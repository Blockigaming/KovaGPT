import { useEffect, useRef, useState } from "react";
import type { InboxAccount } from "@/lib/inbox-model";

export function useInboxAccounts(owner: string | null | undefined, refreshKey = "") {
  const current = useRef(owner);
  current.current = owner;
  const [state, setState] = useState<{
    owner: string | null;
    accounts: InboxAccount[];
    loading: boolean;
    error: boolean;
  }>({ owner: null, accounts: [], loading: true, error: false });
  useEffect(() => {
    if (!owner) return;
    const controller = new AbortController();
    const publish = (accounts: InboxAccount[], error: boolean) => {
      if (!controller.signal.aborted && current.current === owner)
        setState({ owner, accounts, loading: false, error });
    };
    void import("@/lib/inbox-accounts-client")
      .then(({ watchInboxAccounts }) => {
        if (!controller.signal.aborted) watchInboxAccounts(owner, controller.signal, publish);
      })
      .catch(() => publish([], true));
    return () => controller.abort();
  }, [owner, refreshKey]);
  return owner && state.owner === owner
    ? state
    : { accounts: [], loading: Boolean(owner), error: false };
}
