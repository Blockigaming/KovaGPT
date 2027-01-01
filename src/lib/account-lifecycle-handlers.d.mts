import type { AuthedCaller } from "./api-auth.server";
export function makeAccountLifecycleHandlers(options: {
  authenticate: (request: Request) => Promise<AuthedCaller | Response>;
  immediateDeletionEnabled?: () => boolean;
}): {
  GET: (context: { request: Request }) => Promise<Response>;
  DELETE: (context: { request: Request }) => Promise<Response>;
  POST: (context: { request: Request }) => Promise<Response>;
  PATCH: (context: { request: Request }) => Promise<Response>;
};
export function freshAccountDeletionAuthentication(
  claims: unknown,
  userId: string,
  now?: number,
): string | null;
