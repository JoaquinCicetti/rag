import type { MiddlewareHandler } from "hono";
import { clientOf } from "./client.ts";

export interface RateWindow {
  limit: number;
  windowMs: number;
}

export interface RateLimitOptions {
  windows: Array<RateWindow>;
  now: () => number;
}

interface Usage {
  count: number;
  resetAt: number;
}

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const MAX_TRACKED = 10_000;

export const perMinuteAndDay = (perMinute: number, perDay: number): Array<RateWindow> => {
  const windows = [
    { limit: perMinute, windowMs: MINUTE_MS },
    { limit: perDay, windowMs: DAY_MS },
  ];
  return windows.filter((window) => window.limit > 0);
};

export const createRateLimit = (options: RateLimitOptions): MiddlewareHandler => {
  const usage = new Map<string, Usage>();

  const current = (key: string, window: RateWindow, now: number): Usage => {
    const known = usage.get(key);
    if (known && known.resetAt > now) return known;
    const fresh = { count: 0, resetAt: now + window.windowMs };
    usage.set(key, fresh);
    return fresh;
  };

  const forgetExpired = (now: number): void => {
    for (const [key, entry] of usage) {
      if (entry.resetAt <= now) usage.delete(key);
    }
  };

  return async (context, next) => {
    const now = options.now();
    const client = clientOf(context);
    const entries = options.windows.map((window) => current(`${client}:${window.windowMs}`, window, now));
    const fullIndex = entries.findIndex((entry, index) => entry.count >= options.windows[index]!.limit);
    if (fullIndex >= 0) {
      const retryAfter = Math.ceil((entries[fullIndex]!.resetAt - now) / 1000);
      context.header("retry-after", String(retryAfter));
      return context.json({ error: "too many questions, try again later" }, 429);
    }
    for (const entry of entries) entry.count++;
    if (usage.size > MAX_TRACKED) forgetExpired(now);
    await next();
  };
};
