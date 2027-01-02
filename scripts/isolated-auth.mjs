// Build-only. Do not publish the environment or any credential as a Vite define.
export function isolatedAuthOrigin(mode, command, env) {
  if (mode !== "auth-isolated") {
    if (env.KOVA_ISOLATED_AUTH_PROJECT_REF) {
      throw new Error("KOVA_ISOLATED_AUTH_PROJECT_REF requires an auth-isolated build");
    }
    return "";
  }
  const ref = env.KOVA_ISOLATED_AUTH_PROJECT_REF;
  if (
    command !== "build" ||
    env.KOVA_BROWSER_PREVIEW !== "node" ||
    env.AZURE_ENVIRONMENT ||
    env.CONTAINER_APP_NAME ||
    typeof ref !== "string" ||
    !/^[a-z0-9]{20}$/u.test(ref) ||
    ref === "mfbycmbjygcfkrsuepxf" ||
    ref === "oztdrjtdglkizlewnulh"
  ) {
    throw new Error("Use a separate Supabase project for the isolated Node build");
  }
  const origin = "https://" + ref + ".supabase.co";
  if (
    env.SUPABASE_URL !== origin ||
    env.VITE_SUPABASE_URL !== origin ||
    env.KOVA_AUTH_MODE !== "supabase" ||
    env.VITE_KOVA_AUTH_MODE !== "supabase" ||
    !/^sb_publishable_[a-zA-Z0-9_-]{16,}$/u.test(env.VITE_SUPABASE_PUBLISHABLE_KEY ?? "") ||
    env.VITE_SUPABASE_PUBLISHABLE_KEY !== env.SUPABASE_PUBLISHABLE_KEY ||
    env.VITE_KOVA_AUTH_ORIGIN ||
    (env.VITE_KOVA_HOSTED_PHONE_AUTH_ENABLED || "false") !== "false"
  ) {
    throw new Error(
      "Isolated verification requires matching Supabase settings and same-origin requests",
    );
  }
  if (
    env.VITE_KOVA_STAGING_PHONE_ASSOCIATION === "true" &&
    !/^[a-zA-Z0-9_-]{10,100}$/u.test(env.VITE_KOVA_HOSTED_CAPTCHA_SITE_KEY ?? "")
  ) {
    throw new Error("Phone association requires a dedicated CAPTCHA site key");
  }
  return origin;
}
