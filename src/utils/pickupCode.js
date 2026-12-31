// Code de retrait reçu par notification (`otp_pickup`), valable 5 minutes.
export const PICKUP_CODE_KIND = 'parcel_pickup_code';
export const PICKUP_CODE_TTL_MS = 5 * 60 * 1000;

// Lu dans le message seul : la référence du titre contient aussi des chiffres.
export const extractPickupCode = (message) => String(message || '').match(/(?<!\d)\d{6}(?!\d)/)?.[0] ?? null;
