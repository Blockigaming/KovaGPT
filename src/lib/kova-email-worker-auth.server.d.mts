export type EmailWorkerIdentity = { runId: string; issuedAt: string };
export const STAGING_ENTERPRISE_EMAIL_ORIGIN: RegExp;
export function signEmailWorkerRequest(identity: EmailWorkerIdentity, secret: string): string;
export function signStagingEnterpriseEmailRequest(
  identity: EmailWorkerIdentity & { requestId: string; origin: string },
  secret: string,
): string;
export function authenticateEmailWorkerRequest(
  request: Request,
  env?: { KOVA_EMAIL_WORKER_SECRET?: string },
  now?: number,
  staging?: boolean,
): EmailWorkerIdentity & { requestId?: string };
