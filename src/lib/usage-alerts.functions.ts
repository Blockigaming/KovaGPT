import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { loose } from "@/lib/supabase-loose";

const alertSchema = z.object({
  warningEnabled: z.boolean().default(true),
  warningPercent: z.number().int().min(1).max(99).default(80),
  limitEnabled: z.boolean().default(true),
  dismissed: z.array(z.string().max(160)).max(128).default([]),
});
export type UsageAlertSettings = z.infer<typeof alertSchema>;
const ownerSchema = z.object({ ownerId: z.string().uuid() });
const defaults = () => alertSchema.parse({});
const parse = (settings: unknown) => alertSchema.safeParse(settings).data ?? defaults();

export const readUsageAlerts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => ownerSchema.parse(input))
  .handler(async ({ context, data }): Promise<UsageAlertSettings> => {
    if (context.userId !== data.ownerId) throw new Error("Your account changed.");
    const result = await loose(context.supabase)
      .from("user_preferences")
      .select("settings")
      .eq("user_id", context.userId)
      .abortSignal(AbortSignal.timeout(8000))
      .maybeSingle();
    if (result.error) throw new Error("Usage alert preferences could not be loaded.");
    return parse(result.data?.settings?.usage_alerts);
  });

export const updateUsageAlerts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) =>
    ownerSchema
      .extend({
        change: z.discriminatedUnion("kind", [
          z.object({
            kind: z.literal("preferences"),
            warningEnabled: z.boolean(),
            warningPercent: z.number().int().min(1).max(99),
            limitEnabled: z.boolean(),
          }),
          z.object({ kind: z.literal("dismiss"), key: z.string().min(1).max(160) }),
        ]),
      })
      .parse(input),
  )
  .handler(async ({ context, data }): Promise<UsageAlertSettings> => {
    if (context.userId !== data.ownerId) throw new Error("Your account changed.");
    const table = () => loose(context.supabase).from("user_preferences");
    for (let attempt = 0; attempt < 3; attempt++) {
      const current = await table()
        .select("settings,updated_at")
        .eq("user_id", context.userId)
        .abortSignal(AbortSignal.timeout(8000))
        .maybeSingle();
      if (current.error) throw new Error("Usage alert preferences could not be loaded.");
      const prior = parse(current.data?.settings?.usage_alerts);
      const change = data.change;
      const next: UsageAlertSettings =
        change.kind === "dismiss"
          ? {
              ...prior,
              dismissed: [...prior.dismissed.filter((key) => key !== change.key), change.key].slice(
                -128,
              ),
            }
          : {
              ...prior,
              warningEnabled: change.warningEnabled,
              warningPercent: change.warningPercent,
              limitEnabled: change.limitEnabled,
            };
      const settings = { ...current.data?.settings, usage_alerts: next };
      const updated_at = new Date().toISOString();
      const query = current.data
        ? table()
            .update({ settings, updated_at })
            .eq("user_id", context.userId)
            .eq("updated_at", current.data.updated_at)
            .eq("settings", JSON.stringify(current.data.settings))
        : table().insert({ user_id: context.userId, settings, updated_at });
      const result = await query
        .select("user_id")
        .abortSignal(AbortSignal.timeout(8000))
        .maybeSingle();
      if (!result.error && result.data) return next;
      if (result.error && result.error.code !== "23505") break;
    }
    throw new Error("Usage alert preferences could not be saved. Try again.");
  });
