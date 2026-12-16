import { afterEach, describe, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { createAdminRoutes, type AdminDeps } from "../src/api/admin.ts";
import { createAdminAccess } from "../src/api/session.ts";
import { jsonError } from "../src/api/errors.ts";
import { LinkQueue } from "../src/ingest/linkQueue.ts";
import type { UploadedSource } from "../src/ingest/remote.ts";
import type { LLM } from "../src/generation/llm.ts";
import type { CatalogModel } from "../src/generation/openrouterCatalog.ts";
import { ModelSettings } from "../src/settings/modelSettings.ts";

const PASSWORD = "test-password";
const CATALOG: Array<CatalogModel> = [{ id: "acme/free-model:free", name: "Acme Free", contextLength: 8192, supportsTools: true }];
const settingsDirs: Array<string> = [];

const fakeLLM = (): LLM => ({
  model: "fake",
  chat: async () => ({ text: "", model: "fake" }),
});

const settingsFile = (): string => {
  const dir = join(tmpdir(), `admin-settings-${crypto.randomUUID()}`);
  settingsDirs.push(dir);
  return join(dir, "models.json");
};

afterEach(async () => {
  const dirs = settingsDirs.splice(0);
  await Promise.all(dirs.map((dir) => rm(dir, { recursive: true, force: true })));
});

interface Harness {
  app: Hono;
  queue: LinkQueue;
  cleared: Array<string>;
  uploads: Array<UploadedSource>;
}

const harness = (password: string = PASSWORD): Harness => {
  const cleared: Array<string> = [];
  const uploads: Array<UploadedSource> = [];
  const ingestUpload = async (upload: UploadedSource): Promise<number> => {
    uploads.push(upload);
    return 5;
  };
  const store = {
    clear: async () => {
      cleared.push("clear");
    },
    ensureCollection: async () => {
      cleared.push("ensure");
    },
  };
  const models = new ModelSettings({ file: settingsFile(), envDefault: "ollama:qwen3.5:35b", hasOpenRouterKey: true, llmFor: fakeLLM, freeOpenRouterModels: async () => CATALOG.map((model) => model.id) });
  const deps: AdminDeps = { store, embedder: { dim: 4 }, models, catalog: async () => CATALOG, ingestUpload };
  const queue = new LinkQueue(async () => 2);
  const app = new Hono();
  app.use("/admin/*", createAdminAccess(password).guard);
  app.route("/admin", createAdminRoutes(deps, queue));
  app.onError(jsonError);
  return { app, queue, cleared, uploads };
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

const postUpload = (app: Hono, url: string, file: File): Response | Promise<Response> => {
  const body = new FormData();
  body.set("url", url);
  body.set("file", file);
  return app.request("/admin/uploads", { method: "POST", headers: { authorization: `Bearer ${PASSWORD}` }, body });
};

const pdfFile = (): File => new File(["%PDF-1.4 grain"], "hazard-alert.pdf", { type: "application/pdf" });

describe("admin uploads", () => {
  test("ingests the file under the link it came from", async () => {
    const { app, queue, uploads } = harness();
    const response = await postUpload(app, "https://a.example/hazard-alert.pdf", pdfFile());
    expect(response.status).toBe(202);
    await queue.idle();
    expect(queue.list()).toEqual([{ url: "https://a.example/hazard-alert.pdf", status: "done", chunks: 5 }]);
    expect(uploads).toEqual([{ url: "https://a.example/hazard-alert.pdf", extension: ".pdf", bytes: new TextEncoder().encode("%PDF-1.4 grain") }]);
  });

  test("refuses a file with no web link", async () => {
    const { app, queue } = harness();
    const response = await postUpload(app, "hazard-alert.pdf", pdfFile());
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "url must be the http or https link the file came from" });
    expect(queue.list()).toEqual([]);
  });

  test("refuses a format the parsers do not read", async () => {
    const { app, queue } = harness();
    const image = new File(["png"], "photo.png", { type: "image/png" });
    const response = await postUpload(app, "https://a.example/photo.png", image);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'unsupported file type "image/png"' });
    expect(queue.list()).toEqual([]);
  });
});

const putModels = (app: Hono, body: object): Response | Promise<Response> =>
  app.request("/admin/models", {
    method: "PUT",
    headers: { "content-type": "application/json", authorization: `Bearer ${PASSWORD}` },
    body: JSON.stringify(body),
  });

const getModels = (app: Hono): Response | Promise<Response> =>
  app.request("/admin/models", { headers: { authorization: `Bearer ${PASSWORD}` } });

describe("admin models", () => {
  test("starts from the env model and lists the free catalog", async () => {
    const { app } = harness();
    const response = await getModels(app);
    expect(await response.json()).toEqual({ defaultModel: "ollama:qwen3.5:35b", offered: ["ollama:qwen3.5:35b"], catalog: CATALOG });
  });

  test("saves the offered models and the default", async () => {
    const { app } = harness();
    const settings = { defaultModel: "openrouter:acme/free-model:free", offered: ["ollama:qwen3.5:35b", "openrouter:acme/free-model:free"] };
    const saved = await putModels(app, settings);
    expect(saved.status).toBe(200);
    const response = await getModels(app);
    expect(await response.json()).toEqual({ ...settings, catalog: CATALOG });
  });

  test("refuses a default that is not offered", async () => {
    const { app } = harness();
    const response = await putModels(app, { defaultModel: "openrouter:acme/other:free", offered: ["ollama:qwen3.5:35b"] });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "the default model must be one of the offered models" });
  });
});
