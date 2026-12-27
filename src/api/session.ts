import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { Hono, type Context, type MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { config } from "../config.ts";
import { clientOf } from "./client.ts";
import { createTwoFactor } from "./twoFactor.ts";

export interface AdminAccess {
  guard: MiddlewareHandler;
  routes: Hono;
}

export interface AdminAccessOptions {
  failedLoginDelayMs: number;
  totpSecret: string;
}

interface LoginBody {
  password?: unknown;
  code?: unknown;
}

interface Attempts {
  count: number;
  resetAt: number;
}

const COOKIE = "rag_admin";
const SESSION_MS = 12 * 60 * 60 * 1000;
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const BEARER = /^Bearer (.+)$/;
const DEFAULT_OPTIONS: AdminAccessOptions = Object.freeze({
  failedLoginDelayMs: 600,
  totpSecret: config.api.adminTotpSecret,
});

const emptyBody = (): LoginBody => ({});

const digest = (value: string): Buffer => createHash("sha256").update(value).digest();

const sameSecret = (candidate: unknown, secret: string): boolean => {
  if (typeof candidate !== "string" || secret === "") return false;
  return timingSafeEqual(digest(candidate), digest(secret));
};

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const isHttps = (context: Context): boolean => context.req.header("x-forwarded-proto") === "https";

export const createAdminAccess = (
  password: string = config.api.adminPassword,
  options: AdminAccessOptions = DEFAULT_OPTIONS,
): AdminAccess => {
  const sessions = new Map<string, number>();
  const attempts = new Map<string, Attempts>();
  const twoFactor = createTwoFactor(options.totpSecret);

  const hasSession = (context: Context): boolean => {
    const token = getCookie(context, COOKIE);
    if (!token) return false;
    const expires = sessions.get(token);
    return expires !== undefined && expires > Date.now();
  };

  const bearerOf = (context: Context): string | undefined => context.req.header("authorization")?.match(BEARER)?.[1];

  const takeAttempt = (client: string): boolean => {
    const now = Date.now();
    const known = attempts.get(client);
    if (!known || known.resetAt <= now) {
      attempts.set(client, { count: 1, resetAt: now + ATTEMPT_WINDOW_MS });
      return true;
    }
    known.count++;
    return known.count <= MAX_ATTEMPTS;
  };

  const startSession = (context: Context): void => {
    const now = Date.now();
    for (const [token, expires] of sessions) {
      if (expires <= now) sessions.delete(token);
    }
    const token = randomBytes(32).toString("hex");
    sessions.set(token, now + SESSION_MS);
    setCookie(context, COOKIE, token, {
      httpOnly: true,
      secure: isHttps(context),
      sameSite: "Strict",
      path: "/",
      maxAge: SESSION_MS / 1000,
    });
  };

  const guard: MiddlewareHandler = async (context, next) => {
    if (password === "") return context.json({ error: "admin is disabled: set ADMIN_PASSWORD" }, 403);
    if (hasSession(context)) return next();
    const bearer = bearerOf(context);
    if (bearer === undefined) return context.json({ error: "wrong or missing admin password" }, 401);
    // The password alone must not skip the code, so scripts sign in at /admin/login and keep the cookie.
    if (twoFactor.enabled) return context.json({ error: "two-factor is on: sign in at /admin/login" }, 401);
    const client = clientOf(context);
    if (!takeAttempt(client)) return context.json({ error: "too many attempts, try again later" }, 429);
    if (!sameSecret(bearer, password)) return context.json({ error: "wrong or missing admin password" }, 401);
    attempts.delete(client);
    return next();
  };

  const routes = new Hono();

  routes.get("/session", (context) =>
    context.json({ admin: hasSession(context), enabled: password !== "", twoFactor: twoFactor.enabled }),
  );

  routes.post("/login", async (context) => {
    const client = clientOf(context);
    if (!takeAttempt(client)) return context.json({ error: "too many attempts, try again later" }, 429);
    const body = (await context.req.json().catch(emptyBody)) as LoginBody;
    // The code is only looked at after the right password, so a guess cannot use one up.
    if (!sameSecret(body.password, password) || !twoFactor.accepts(body.code)) {
      await sleep(options.failedLoginDelayMs);
      return context.json({ error: twoFactor.enabled ? "wrong password or code" : "wrong password" }, 401);
    }
    attempts.delete(client);
    startSession(context);
    return context.json({ ok: true });
  });

  routes.post("/logout", (context) => {
    const token = getCookie(context, COOKIE);
    if (token) sessions.delete(token);
    deleteCookie(context, COOKIE, { path: "/" });
    return context.json({ ok: true });
  });

  return { guard, routes };
};
