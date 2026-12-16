export const NATIVE_AI_CONSENT_VERSION: string;
export const NATIVE_AI_CONSENT_PATH: string;
export function isNativeIOSRequest(request: Request): boolean;
export function nativeAPIRequiresConsent(request: Request): boolean;
export function makeNativeAIConsentPolicy<T extends { userId: string }>(options: {
  authenticate: (request: Request) => Promise<T | null | Response>;
  read: (auth: T) => Promise<unknown>;
  decide: (auth: T, accepted: boolean) => Promise<unknown>;
  enabled: () => boolean;
}): {
  requireConsent: (request: Request) => Promise<Response | null>;
  endpoint: (request: Request) => Promise<Response>;
};
