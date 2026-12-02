import { z } from "zod";
import { consumerModel } from "./consumer-model-selection.mjs";
import { enterpriseCommercialErrors } from "./enterprise-commercial-policy.mjs";

export const ENTERPRISE_FEATURES = [
  "companyKnowledge",
  "workspaceAgents",
  "workspaceAdministration",
  "memberInvitations",
  "sharedResources",
  "usageAnalytics",
  "billing",
  "sso",
  "securitySettings",
  "auditLogs",
  "work",
  "autonomousCoding",
  "acceleratedExecution",
  "deepResearch",
  "imageGeneration",
  "fileUploads",
  "voice",
  "cloudBrowser",
  "computerUse",
  "plugins",
  "scheduledTasks",
  "customAssistants",
  "experimentalFeatures",
  "adFree",
] as const;

export const ENTERPRISE_LIMITS = [
  "workRuns",
  "codingRuns",
  "acceleratedRuns",
  "researchRuns",
  "images",
  "uploadCount",
  "uploadBytes",
  "storageBytes",
  "voiceSeconds",
  "cloudBrowserSeconds",
  "computerUseSeconds",
  "pluginCalls",
  "scheduledTaskRuns",
  "customAssistants",
  "workspaceAgents",
] as const;

export const ENTERPRISE_OVERAGE_METRICS = [...ENTERPRISE_LIMITS, "workspaceTokens"] as const;

// These metrics have an actual organization-scoped execution and settlement
// path. Do not publish a contractual charge for a personal-only route.
export const ENTERPRISE_SETTLED_METRICS = [
  "workspaceTokens",
  "workRuns",
  "codingRuns",
  "researchRuns",
  "uploadCount",
  "uploadBytes",
  "images",
  "voiceSeconds",
  "cloudBrowserSeconds",
  "computerUseSeconds",
  "pluginCalls",
  "scheduledTaskRuns",
] as const;

const metricFeature = {
  workRuns: "work",
  codingRuns: "autonomousCoding",
  acceleratedRuns: "acceleratedExecution",
  researchRuns: "deepResearch",
  uploadCount: "fileUploads",
  uploadBytes: "fileUploads",
  images: "imageGeneration",
  voiceSeconds: "voice",
  cloudBrowserSeconds: "cloudBrowser",
  computerUseSeconds: "computerUse",
  pluginCalls: "plugins",
  scheduledTaskRuns: "scheduledTasks",
} as const;

// Match the largest organization size accepted by the Enterprise intake.
export const ENTERPRISE_MAX_SEATS = 100_000;
export const ENTERPRISE_REASONING = ["lite", "medium", "high", "max", "ultra"] as const;
const money = z.number().int().min(0).max(100_000_000);
const allowance = z.number().int().min(0).max(1_000_000_000_000);
const label = z.string().trim().min(1).max(120);
const extra = z.strictObject({ name: label, amountCents: money });
export const enterprisePlanSchema = z
  .strictObject({
    name: label,
    organizationName: label,
    currency: z.enum(["usd", "eur", "gbp", "cad", "aud"]),
    interval: z.enum(["month", "year"]),
    contractMonths: z.number().int().min(1).max(120),
    seatCount: z.number().int().min(1).max(ENTERPRISE_MAX_SEATS),
    flatPriceCents: money,
    seatPriceCents: money,
    discountBasisPoints: z.number().int().min(0).max(10_000),
    trialDays: z.number().int().min(0).max(365),
    autoRenew: z.boolean(),
    renewalTerms: z.string().trim().max(4000),
    cancellationTerms: z.string().trim().max(4000),
    support: label,
    addons: z.array(extra).max(40),
    overages: z
      .array(
        z.strictObject({
          allowance: z.enum(ENTERPRISE_OVERAGE_METRICS),
          amountCents: money,
          unitSize: z.number().int().min(1).max(1_000_000),
          invoiceDueDays: z.number().int().min(1).max(365).optional(),
        }),
      )
      .max(40),
    entitlements: z.strictObject({
      features: z.partialRecord(z.enum(ENTERPRISE_FEATURES), z.boolean()),
      limits: z.partialRecord(z.enum(ENTERPRISE_LIMITS), allowance),
      models: z.record(
        z.string().refine((id) => Boolean(consumerModel(id))),
        allowance,
      ),
      reasoning: z.array(z.enum(ENTERPRISE_REASONING)).max(ENTERPRISE_REASONING.length),
      memberRequestLimit: allowance.optional(),
      memberTokenLimit: allowance.optional(),
      workspaceCredits: allowance,
      apiCredits: allowance,
      spendCapCents: money,
      creditReset: z.enum(["monthly", "annual", "never"]),
      pluginIds: z.array(label).max(50),
      experimentalKeys: z.array(label).max(50),
      administration: z
        .array(z.enum(["members", "billing", "security", "resources", "usage"]))
        .max(5),
    }),
  })
  .superRefine((plan, ctx) => {
    if (
      (plan.interval === "year" && plan.contractMonths % 12 !== 0) ||
      enterprisePrice(plan) > 100_000_000
    )
      ctx.addIssue({
        code: "custom",
        message: "Contract must fit the billing interval and price ceiling.",
      });
  });
export type EnterprisePlan = z.infer<typeof enterprisePlanSchema>;

export function enterprisePrice(
  plan: Pick<
    EnterprisePlan,
    "seatCount" | "flatPriceCents" | "seatPriceCents" | "addons" | "discountBasisPoints"
  >,
) {
  const base =
    plan.flatPriceCents +
    plan.seatCount * plan.seatPriceCents +
    plan.addons.reduce((total, addon) => total + addon.amountCents, 0);
  // Basis-point multiplication can exceed safe integer range for large seat quotes.
  return Number((BigInt(base) * BigInt(10_000 - plan.discountBasisPoints) + 5_000n) / 10_000n);
}

// Keep historical accepted agreements readable. Enforce the current commercial
// model on all new proposals, published offers, and negotiated amendments.
export function supportsEnterpriseOverage(plan: EnterprisePlan) {
  if (
    !plan.overages.length ||
    plan.interval !== "month" ||
    plan.currency !== "usd" ||
    plan.entitlements.creditReset !== "monthly" ||
    new Set(plan.overages.map((rate) => rate.allowance)).size !== plan.overages.length
  )
    return false;
  const due = plan.overages[0].invoiceDueDays;
  return plan.overages.every((rate) => {
    const feature = metricFeature[rate.allowance as keyof typeof metricFeature];
    return (
      ENTERPRISE_SETTLED_METRICS.some((metric) => metric === rate.allowance) &&
      rate.amountCents > 0 &&
      due !== undefined &&
      rate.invoiceDueDays === due &&
      plan.entitlements.spendCapCents >= rate.amountCents &&
      (rate.allowance === "workspaceTokens" ||
        (feature !== undefined &&
          plan.entitlements.features[feature] === true &&
          plan.entitlements.limits[rate.allowance] !== undefined))
    );
  });
}

export const enterpriseOfferSchema = enterprisePlanSchema.superRefine((plan, context) => {
  if (plan.overages.length && !supportsEnterpriseOverage(plan)) {
    context.addIssue({
      code: "custom",
      path: ["overages"],
      message:
        "Use unique supported usage rates, with explicit allowances, one invoice due date and the negotiated monthly spending cap.",
    });
  }
  for (const [field, message] of enterpriseCommercialErrors(plan, enterprisePrice(plan))) {
    context.addIssue({ code: "custom", path: field.split("."), message });
  }
});
