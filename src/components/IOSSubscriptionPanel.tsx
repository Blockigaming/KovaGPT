import { useEffect, useRef, useSyncExternalStore } from "react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import {
  changeIOSSubscription,
  getIOSBillingServerState,
  getIOSBillingState,
  refreshIOSSubscriptions,
  subscribeIOSBilling,
} from "@/lib/ios-subscriptions";

export function IOSSubscriptionPanel({
  ownerId,
  planStatus,
  onPlanChanged,
}: {
  ownerId: string | null;
  planStatus: string;
  onPlanChanged: () => void;
}) {
  const state = useSyncExternalStore(
    subscribeIOSBilling,
    getIOSBillingState,
    getIOSBillingServerState,
  );
  const revision = useRef(state.revision);
  const current = state.ownerId === ownerId;
  const catalog = current ? state.catalog : null;
  useEffect(() => {
    if (!current || revision.current === state.revision) return;
    revision.current = state.revision;
    onPlanChanged();
  }, [current, state.revision, onPlanChanged]);
  return (
    <section className="space-y-4" aria-label="iOS subscriptions" aria-busy={state.busy}>
      <h3>Current plan</h3>
      <p role="status">{planStatus}</p>
      {!ownerId ? (
        <p className="text-sm text-muted-foreground">
          Log in to see your plan and App Store purchases.
        </p>
      ) : (
        <>
          {current && state.status === "loading" && (
            <p role="status">Checking App Store subscriptions…</p>
          )}
          {current && state.status === "unavailable" && (
            <p className="text-sm text-muted-foreground">
              App Store purchases are not available in this build.
            </p>
          )}
          {current && state.error && (
            <p role="alert" className="text-sm text-destructive">
              {state.error}
            </p>
          )}
          {current && state.notice && (
            <p role="status" className="text-sm">
              {state.notice}
            </p>
          )}
          {catalog?.purchaseAllowed && state.status === "ready" && (
            <div className="grid gap-3">
              {catalog.products.map((plan) => {
                const product = state.products.find((p) => p.id === plan.id);
                if (!product) return null;
                const period = `${product.periodValue === 1 ? "" : `${product.periodValue} `}${product.periodUnit}${product.periodValue === 1 ? "" : "s"}`;
                return (
                  <div key={plan.id} className="space-y-2 rounded-xl border border-border p-4">
                    <h4 className="font-medium">KovaGPT {plan.tier === "plus" ? "Plus" : "Pro"}</h4>
                    <p className="text-sm">
                      {product.displayPrice} / {period}
                    </p>
                    <p className="text-sm text-muted-foreground">{product.description}</p>
                    <Button
                      disabled={state.busy}
                      onClick={() => void changeIOSSubscription("purchase", plan.id)}
                    >
                      Subscribe with Apple
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
          {catalog && (
            <>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  disabled={state.busy}
                  onClick={() => void changeIOSSubscription("restore")}
                >
                  Restore purchases
                </Button>
                {catalog.managedByApple && (
                  <Button
                    variant="outline"
                    disabled={state.busy}
                    onClick={() => void changeIOSSubscription("manage")}
                  >
                    Manage Apple subscription
                  </Button>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                Payment is charged to your Apple Account. Subscriptions renew automatically unless
                cancelled at least 24 hours before the current period ends. Manage or cancel in your
                Apple Account settings.
              </p>
              <p className="flex gap-4 text-sm">
                <Link to="/terms" className="inline-flex min-h-11 items-center underline">
                  Terms of Service
                </Link>
                <Link to="/privacy" className="inline-flex min-h-11 items-center underline">
                  Privacy Policy
                </Link>
              </p>
            </>
          )}
          <Button
            variant="outline"
            disabled={state.busy}
            onClick={() => {
              onPlanChanged();
              void refreshIOSSubscriptions();
            }}
          >
            Refresh subscription status
          </Button>
        </>
      )}
    </section>
  );
}
