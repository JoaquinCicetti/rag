import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { createAdminRoutes, type AdminDeps } from "../src/api/admin.ts";
import { createAdminAccess } from "../src/api/session.ts";
import { jsonError } from "../src/api/errors.ts";
import { LinkQueue } from "../src/ingest/linkQueue.ts";

const PASSWORD = "test-password";

interface Harness {
  app: Hono;
  queue: LinkQueue;
  cleared: Array<string>;
}

const harness = (password: string = PASSWORD): Harness => {
  const cleared: Array<string> = [];
  const store = {
    clear: async () => {
      cleared.push("clear");
    },
    ensureCollection: async () => {
      cleared.push("ensure");
    },
  };
  const deps: AdminDeps = { store, embedder: { dim: 4 } };
  const queue = new LinkQueue(async () => 2);
  const app = new Hono();
  app.use("/admin/*", createAdminAccess(password).guard);
  app.route("/admin", createAdminRoutes(deps, queue));
  app.onError(jsonError);
  return { app, queue, cleared };
};

const postLinks = (app: Hono, body: object, password: string = PASSWORD): Response | Promise<Response> =>
  app.request("/admin/links", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${password}` },
    body: JSON.stringify(body),
  });

describe("admin links", () => {
  test("a wrong password is refused", async () => {
    const { app, queue } = harness();
    const response = await postLinks(app, { urls: ["https://a.example"] }, "wrong");
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "wrong or missing admin password" });
    expect(queue.list()).toEqual([]);
  });

  test("with no password configured the admin is off", async () => {
    const { app } = harness("");
    const response = await postLinks(app, { urls: ["https://a.example"] }, "");
    expect(response.status).toBe(403);
  });

  test("queues the links and ingests them", async () => {
    const { app, queue, cleared } = harness();
    const response = await postLinks(app, { urls: ["https://a.example"] });
    expect(response.status).toBe(202);
    await queue.idle();
    expect(queue.list()).toEqual([{ url: "https://a.example", status: "done", chunks: 2 }]);
    expect(cleared).toEqual([]);
  });

  test("refuses anything that is not a web link", async () => {
    const { app, queue } = harness();
    const response = await postLinks(app, { urls: ["https://a.example", "file:///etc/passwd"] });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "every link must be an http or https URL", invalid: ["file:///etc/passwd"] });
    expect(queue.list()).toEqual([]);
  });

  test("replace empties the index before queueing", async () => {
    const { app, queue, cleared } = harness();
    await postLinks(app, { urls: ["https://old.example"] });
    await queue.idle();
    const response = await postLinks(app, { urls: ["https://new.example"], replace: true });
    expect(response.status).toBe(202);
    await queue.idle();
    expect(cleared).toEqual(["clear", "ensure"]);
    expect(queue.list()).toEqual([{ url: "https://new.example", status: "done", chunks: 2 }]);
  });
});
