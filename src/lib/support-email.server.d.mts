export const SUPPORT_SENDER: string;
export function sendSupportEmail(
  message: {
    apiKey: string | undefined;
    to: string;
    replyTo: string;
    subject: string;
    html: string;
    text: string;
    idempotencyKey: string;
  },
  fetcher?: typeof fetch,
): Promise<string>;
