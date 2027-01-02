import { z } from "zod";

export const ORGANIZATION_SIZES = ["1–49", "50–249", "250–999", "1,000+"] as const;
export const BILLING_PREFERENCES = ["monthly", "annual", "flexible"] as const;

const notes = (maximum: number) => z.string().trim().max(maximum).optional();
const site = z
  .string()
  .trim()
  .max(253)
  .transform((raw, context) => {
    try {
      const url = new URL(raw.includes("://") ? raw : `https://${raw}`);
      if (
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        url.port ||
        !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(url.hostname)
      )
        throw new Error("invalid URL");
      return url.origin;
    } catch {
      context.addIssue({ code: "custom", message: "Enter a valid company website." });
      return z.NEVER;
    }
  });
export const enterpriseRequestSchema = z.strictObject({
  contactName: z.string().trim().min(2).max(120),
  email: z.email().trim().max(254).toLowerCase(),
  organizationName: z.string().trim().min(2).max(160),
  website: site,
  organizationSize: z.enum(ORGANIZATION_SIZES),
  requestedSeats: z.number().int().min(1).max(100000),
  useCases: z.string().trim().min(10).max(3000),
  expectedUsage: notes(1800),
  requestedCapabilities: notes(1800),
  securityRequirements: notes(1800),
  billingPreference: z.enum(BILLING_PREFERENCES),
  estimatedBudget: notes(180),
  customization: notes(1800),
  addressLine2: z.literal("").optional(),
});
export type EnterpriseRequest = Omit<z.output<typeof enterpriseRequestSchema>, "addressLine2">;
