import type Stripe from "stripe";

/** Compile-time Stripe contract. No new trial, price mutation, proration or Portal setting. */
export function buildMonthlyIntroSessionParams(input: {
  userId: string;
  customerId: string;
  claimId: string;
  priceId: string;
  couponId: string | null;
  returnUrl: string;
  expiresAt: number;
  sandbox?: boolean;
}): Stripe.Checkout.SessionCreateParams {
  const sessionParams: Stripe.Checkout.SessionCreateParams = {
    ...(input.sandbox ? {} : { integration_identifier: "kovagpt_checkout_wshrfyef" }),
    line_items: [{ price: input.priceId, quantity: 1 }],
    mode: "subscription",
    ui_mode: "hosted_page",
    success_url: input.returnUrl,
    cancel_url: `${new URL(input.returnUrl).origin}/pricing`,
    expires_at: input.expiresAt,
    ...(input.sandbox ? {} : { managed_payments: { enabled: true } }),
    customer: input.customerId,
    metadata: {
      userId: input.userId,
      kovaPolicyClaim: input.claimId,
      kovaPolicyVersion: "monthly-intro-v1",
    },
    subscription_data: { metadata: { userId: input.userId } },
    ...(input.couponId ? { discounts: [{ coupon: input.couponId }] } : {}),
  };
  return sessionParams;
}
