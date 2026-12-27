import { afterEach, beforeEach, describe, expect, setSystemTime, test } from "bun:test";
import { Hono } from "hono";
import { createAdminAccess } from "../src/api/session.ts";

const PASSWORD = "test-password";
const TOTP_SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
const CODE = "081804";
const CODE_TIME = "2005-03-18T01:58:29Z";

const build = (password: string = PASSWORD, totpSecret = ""): Hono => {
  const access = createAdminAccess(password, { failedLoginDelayMs: 0, totpSecret });
  const app = new Hono();
  app.route("/admin", access.routes);
  app.use("/admin/*", access.guard);
  app.get("/admin/links", (context) => context.json({ jobs: [] }));
  return app;
};

const login = (app: Hono, password: string, code?: string): Response | Promise<Response> =>
  app.request("/admin/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ password, code }),
  });

const cookieOf = (response: Response): string => {
  const header = response.headers.get("set-cookie") ?? "";
  return header.split(";")[0] ?? "";
};

const links = (app: Hono, headers: Record<string, string>): Response | Promise<Response> =>
  app.request("/admin/links", { headers });

describe("admin sign-in", () => {
  test("the admin is closed without a session", async () => {
    const response = await links(build(), {});
    expect(response.status).toBe(401);
  });

  test("the right password opens a session that reaches the admin", async () => {
    const app = build();
    const signedIn = await login(app, PASSWORD);
    expect(signedIn.status).toBe(200);
    expect(signedIn.headers.get("set-cookie")).toContain("HttpOnly");
    expect(signedIn.headers.get("set-cookie")).toContain("SameSite=Strict");

    const cookie = cookieOf(signedIn);
    const response = await links(app, { cookie });
    expect(response.status).toBe(200);

    const session = await app.request("/admin/session", { headers: { cookie } });
    expect(await session.json()).toEqual({ admin: true, enabled: true, twoFactor: false });
  });

  test("a wrong password opens nothing", async () => {
    const app = build();
    const refused = await login(app, "wrong");
    expect(refused.status).toBe(401);
    expect(refused.headers.get("set-cookie")).toBeNull();
  });

  test("a made-up cookie is refused", async () => {
    const response = await links(build(), { cookie: "rag_admin=abc" });
    expect(response.status).toBe(401);
  });

  test("signing out ends the session", async () => {
    const app = build();
    const cookie = cookieOf(await login(app, PASSWORD));
    await app.request("/admin/logout", { method: "POST", headers: { cookie } });
    const response = await links(app, { cookie });
    expect(response.status).toBe(401);
  });

  test("the sixth attempt in a row is refused, even with the right password", async () => {
    const app = build();
    for (let attempt = 0; attempt < 5; attempt++) await login(app, "wrong");
    const response = await login(app, PASSWORD);
    expect(response.status).toBe(429);
  });

  test("the password still works as a bearer token", async () => {
    const response = await links(build(), { authorization: `Bearer ${PASSWORD}` });
    expect(response.status).toBe(200);
  });

  test("wrong bearer tokens run out of attempts, and the right one is refused after them", async () => {
    const app = build();
    for (let attempt = 0; attempt < 5; attempt++) {
      const wrong = await links(app, { authorization: "Bearer wrong" });
      expect(wrong.status).toBe(401);
    }
    const response = await links(app, { authorization: `Bearer ${PASSWORD}` });
    expect(response.status).toBe(429);
  });

  test("a script that keeps sending the right bearer token is never blocked", async () => {
    const app = build();
    for (let call = 0; call < 6; call++) {
      const response = await links(app, { authorization: `Bearer ${PASSWORD}` });
      expect(response.status).toBe(200);
    }
  });

  test("a session still works after its visitor ran out of attempts", async () => {
    const app = build();
    const cookie = cookieOf(await login(app, PASSWORD));
    for (let attempt = 0; attempt < 6; attempt++) await login(app, "wrong");
    const response = await links(app, { cookie });
    expect(response.status).toBe(200);
  });

  test("with no password set, nobody signs in", async () => {
    const app = build("");
    const refused = await login(app, "");
    expect(refused.status).toBe(401);
    const response = await links(app, {});
    expect(response.status).toBe(403);
    const session = await app.request("/admin/session");
    expect(await session.json()).toEqual({ admin: false, enabled: false, twoFactor: false });
  });
});

describe("admin sign-in with two-factor on", () => {
  beforeEach(() => {
    setSystemTime(new Date(CODE_TIME));
  });

  afterEach(() => {
    setSystemTime();
  });

  test("the password and the code open a session that reaches the admin", async () => {
    const app = build(PASSWORD, TOTP_SECRET);
    const cookie = cookieOf(await login(app, PASSWORD, CODE));
    const response = await links(app, { cookie });
    expect(response.status).toBe(200);
    const session = await app.request("/admin/session", { headers: { cookie } });
    expect(await session.json()).toEqual({ admin: true, enabled: true, twoFactor: true });
  });

  test("the password alone opens nothing", async () => {
    const refused = await login(build(PASSWORD, TOTP_SECRET), PASSWORD);
    expect(refused.status).toBe(401);
    expect(await refused.json()).toEqual({ error: "wrong password or code" });
    expect(refused.headers.get("set-cookie")).toBeNull();
  });

  test("a wrong password does not use up the code", async () => {
    const app = build(PASSWORD, TOTP_SECRET);
    await login(app, "wrong", CODE);
    const response = await login(app, PASSWORD, CODE);
    expect(response.status).toBe(200);
  });

  test("the password as a bearer token does not skip the code", async () => {
    const response = await links(build(PASSWORD, TOTP_SECRET), { authorization: `Bearer ${PASSWORD}` });
    expect(response.status).toBe(401);
  });
});
