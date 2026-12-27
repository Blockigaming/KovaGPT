/** The public sitekey is build-time configuration; the validation secret stays with Auth. */
export function hostedCaptchaSiteKey(env: Record<string, unknown> = import.meta.env): string {
  const raw = env.VITE_KOVA_HOSTED_CAPTCHA_SITE_KEY;
  if (raw !== undefined && typeof raw !== "string")
    throw new Error("captcha_configuration_invalid");
  const key = typeof raw === "string" ? raw.trim() : "";
  // Published dummy keys must not qualify an actual hosted deployment.
  if (key && (!/^[A-Za-z0-9_-]{10,100}$/u.test(key) || /^[123]x0{10,}/u.test(key)))
    throw new Error("captcha_configuration_invalid");
  return key;
}

export function hostedCaptchaRequired(): boolean {
  const raw: unknown = import.meta.env.VITE_KOVA_HOSTED_CAPTCHA_SITE_KEY;
  return raw !== undefined && (typeof raw !== "string" || raw.trim() !== "");
}

export function hostedCaptchaConfigured(): boolean {
  try {
    return Boolean(hostedCaptchaSiteKey());
  } catch {
    return false;
  }
}

type Turnstile = {
  render: (
    element: HTMLElement,
    options: {
      sitekey: string;
      theme: "dark" | "light";
      size: "flexible";
      retry: "never";
      "refresh-expired": "never";
      callback: (token: string) => void;
      "error-callback": () => void;
      "expired-callback": () => void;
      "timeout-callback": () => void;
    },
  ) => string;
  remove: (widget: string) => void;
};

const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let loading: Promise<Turnstile> | undefined;
function currentTurnstile() {
  return (window as Window & { turnstile?: Turnstile }).turnstile;
}

/** Load only on an explicitly requested hosted challenge, and never accept an unverified token. */
export function loadHostedTurnstile(): Promise<Turnstile> {
  const current = currentTurnstile();
  if (typeof current?.render === "function" && typeof current?.remove === "function")
    return Promise.resolve(current);
  if (loading) return loading;
  loading = new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT;
    script.async = true;
    const timeout = window.setTimeout(fail, 20_000);
    function fail() {
      window.clearTimeout(timeout);
      script.remove();
      reject(new Error("captcha_unavailable"));
    }
    script.onerror = fail;
    script.onload = () => {
      const api = currentTurnstile();
      if (typeof api?.render !== "function" || typeof api?.remove !== "function") {
        fail();
        return;
      }
      window.clearTimeout(timeout);
      resolve(api);
    };
    document.head.append(script);
  }).catch((error) => {
    loading = undefined;
    throw error;
  });
  return loading;
}
