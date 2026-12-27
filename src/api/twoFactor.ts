import { createHmac, timingSafeEqual } from "node:crypto";

export interface TwoFactor {
  enabled: boolean;
  /** Always true while two-factor is off. A code is good for one sign-in. */
  accepts: (candidate: unknown) => boolean;
}

const STEP_MS = 30_000;
const DIGITS = 6;
// A phone's clock may be off, so the codes just before and after the current one count too.
const DRIFT_STEPS = [-1, 0, 1];
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const SECRET = /^[A-Z2-7]{32,}$/;
const CODE = /^\d{6}$/;

const decodeBase32 = (text: string): Buffer => {
  const bits = Array.from(text, (letter) => BASE32.indexOf(letter).toString(2).padStart(5, "0")).join("");
  const bytes = bits.match(/.{8}/g) ?? [];
  return Buffer.from(bytes.map((byte) => Number.parseInt(byte, 2)));
};

// RFC 6238 with SHA-1, thirty seconds and six digits: what every authenticator app reads.
const codeAt = (key: Buffer, step: number): string => {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac("sha1", key).update(counter).digest();
  const offset = digest.readUInt8(digest.length - 1) & 0x0f;
  const number = (digest.readUInt32BE(offset) & 0x7fffffff) % 10 ** DIGITS;
  return String(number).padStart(DIGITS, "0");
};

export const createTwoFactor = (secret: string): TwoFactor => {
  if (secret === "") return { enabled: false, accepts: () => true };
  if (!SECRET.test(secret)) throw new Error("ADMIN_TOTP_SECRET must be 32 or more base32 characters");

  const key = decodeBase32(secret);
  let lastUsedStep = 0;

  const accepts = (candidate: unknown): boolean => {
    const code = typeof candidate === "string" ? candidate.replace(/\s/g, "") : "";
    if (!CODE.test(code)) return false;
    const now = Math.floor(Date.now() / STEP_MS);
    const step = DRIFT_STEPS.map((drift) => now + drift).find((candidateStep) =>
      timingSafeEqual(Buffer.from(codeAt(key, candidateStep)), Buffer.from(code)),
    );
    if (step === undefined || step <= lastUsedStep) return false;
    lastUsedStep = step;
    return true;
  };

  return { enabled: true, accepts };
};
