import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { CONNECTION_FLOWS } from "@/integrations/connection-flows.mjs";

export const DESKTOP_SEARCH_CONNECTORS = [
  "tana",
  "gamma",
  "granola",
  "calendly",
  "canva",
  "box",
  "outlook",
  "outlook-calendar",
  "onedrive",
  "sharepoint",
  "ms-teams",
  "ms-teams-messages",
  "notion",
  "linear",
  "slack",
] as const;

export const searchDesktopConnector = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator(
    z.object({
      owner: z.string().uuid(),
      accountId: z.string().uuid(),
      connector: z.enum(DESKTOP_SEARCH_CONNECTORS),
      query: z.string().trim().min(2).max(300),
    }),
  )
  .handler(async ({ context, data }) => {
    if (context.userId !== data.owner) throw new Error("Account changed.");
    const { getConnectedToolContext, runConnectionAccountSearch } =
      await import("@/integrations/connected-tools.server");
    const connections = await getConnectedToolContext(context.userId);
    return runConnectionAccountSearch(
      context.userId,
      CONNECTION_FLOWS[data.connector].tool,
      { account_id: data.accountId, query: data.query },
      connections,
    );
  });
