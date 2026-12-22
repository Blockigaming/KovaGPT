import type { connect } from "node:http2";
export type ApplePushConfig = {
  teamId: string;
  keyId: string;
  privateKeyPem: string;
  environment: "production" | "sandbox";
  topic: "com.kovagpt.chat";
};
export function normalizeApplePushToken(value: unknown): string;
export function applePushConfiguration(input: {
  enabled?: string;
  teamId?: string;
  keyId?: string;
  privateKeyPem?: string;
  environment?: string;
}): ApplePushConfig | null;
export function applePushAuthorization(config: ApplePushConfig, now?: number): string;
export function appleTaskPushPayload(): {
  aps: { alert: { title: string; body: string }; sound: string; "thread-id": string };
  kind: string;
};
export function sendAppleTaskPush(
  token: string,
  config: ApplePushConfig,
  options: {
    assertCurrent: () => Promise<void>;
    signal: AbortSignal;
    connectImpl?: typeof connect;
    now?: number;
  },
): Promise<"sent" | "expired" | "retry">;
