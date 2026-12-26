import type { requireVerifiedUser, assertNotBanned } from "./api-auth.server";
import type { consumeApplicationRateLimit } from "./distributed-rate-limit.server";
export function audioPreview(
  request: Request,
  deps: {
    env: (name: string) => string | undefined;
    verify: typeof requireVerifiedUser;
    banned: typeof assertNotBanned;
    limit: typeof consumeApplicationRateLimit;
  },
): Promise<Response>;
