export type EnterpriseDelivery = {
  requestId: string;
  providerId: string;
  deliveredAt: string | null;
  errorCode: string | null;
};
export function configuredEnterpriseDeliverySecret(value?: string): Uint8Array | null;
export function receiveEnterpriseDelivery(
  request: Request,
  dependencies: {
    secret?: string;
    record: (event: EnterpriseDelivery) => Promise<void>;
    now?: () => number;
  },
): Promise<Response>;
