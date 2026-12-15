import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { createRateLimit, perMinuteAndDay } from "../src/api/rateLimit.ts";

const MINUTE_MS = 60 * 1000;

interface Clock {
  now: number;
}

const harness = (clock: Clock): Hono => {
  const app = new Hono();
  const limit = createRateLimit({ windows: perMinuteAndDay(2, 3), now: () => clock.now });
  app.post("/ask", limit, (context) => context.json({ ok: true }));
  return app;
};

const askFrom = (app: Hono, ip: string): Response | Promise<Response> =>
  app.request("/ask", { method: "POST", headers: { "cf-connecting-ip": ip } });

const statuses = async (app: Hono, ip: string, count: number): Promise<Array<number>> => {
  const codes: Array<number> = [];
  for (let index = 0; index < count; index++) {
    const response = await askFrom(app, ip);
    codes.push(response.status);
  }
  return codes;
};

describe("createRateLimit", () => {
  test("refuses past the per-minute limit and says when to retry", async () => {
    const clock = { now: Date.parse("2026-12-15T12:00:00Z") };
    const app = harness(clock);
    expect(await statuses(app, "1.1.1.1", 2)).toEqual([200, 200]);
    clock.now += 15_000;
    const refused = await askFrom(app, "1.1.1.1");
    expect(refused.status).toBe(429);
    expect(refused.headers.get("retry-after")).toBe("45");
  });

  test("counts each visitor apart", async () => {
    const app = harness({ now: Date.parse("2026-12-15T12:00:00Z") });
    await statuses(app, "1.1.1.1", 2);
    expect(await statuses(app, "2.2.2.2", 1)).toEqual([200]);
  });

  test("the daily limit holds after the minute resets", async () => {
    const clock = { now: Date.parse("2026-12-15T12:00:00Z") };
    const app = harness(clock);
    await statuses(app, "1.1.1.1", 2);
    clock.now += MINUTE_MS;
    expect(await statuses(app, "1.1.1.1", 2)).toEqual([200, 429]);
  });

  test("a limit of zero turns that window off", () => {
    expect(perMinuteAndDay(0, 50)).toEqual([{ limit: 50, windowMs: 24 * 60 * MINUTE_MS }]);
  });
});
