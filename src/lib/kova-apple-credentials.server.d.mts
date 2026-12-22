export type AppleSigning = { teamId: string; keyId: string; privateKeyPem: string };
export type AppleIdentity = {
  provider: "apple";
  subject: string;
  email: string | null;
  emailVerified: boolean;
};
export function verifyAppleIdentityToken(
  token: string,
  options: { keys: unknown[]; expectedNonceDigest: string; now?: number },
): AppleIdentity;
export function createAppleClientSecret(options: AppleSigning & { now?: number }): string;
export function exchangeAppleNativeCredentials(options: {
  identityToken: string;
  authorizationCode: string;
  expectedNonceDigest: string;
  signing: AppleSigning;
  fetchImpl?: typeof fetch;
  now?: number;
}): Promise<{ identity: AppleIdentity; refreshToken: string }>;
export function revokeAppleRefreshToken(options: {
  refreshToken: string;
  signing: AppleSigning;
  fetchImpl?: typeof fetch;
  now?: number;
}): Promise<void>;
