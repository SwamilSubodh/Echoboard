import { createHmac, timingSafeEqual } from "node:crypto";

export const sign = (data: string, secret: string) =>
  createHmac("sha256", secret).update(data).digest("hex");

/** Compares in constant time, so response times don't reveal the right signature. */
export function isValidSignature(data: string, signature: string, secret: string): boolean {
  const expected = Buffer.from(sign(data, secret));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}
