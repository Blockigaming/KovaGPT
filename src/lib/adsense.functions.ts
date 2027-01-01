import { createServerFn } from "@tanstack/react-start";
import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import { runtimeEnv } from "@/lib/runtime-env.server";
import { isIOSNativeAdvertisingSurface } from "@/lib/adsense-policy.mjs";

// Enable only after AdSense site approval and the certified CMP are configured.
export const getAdSenseConfiguration = createServerFn({ method: "GET" }).handler(() => {
  setResponseHeader("Cache-Control", "private, no-store");
  return {
    enabled:
      !isIOSNativeAdvertisingSurface({ userAgent: getRequest().headers.get("user-agent") }) &&
      runtimeEnv("KOVA_ADSENSE_ENABLED") === "true",
  };
});
