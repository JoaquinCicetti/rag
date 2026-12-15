import { Hono, type MiddlewareHandler } from "hono";
import { bearerAuth } from "hono/bearer-auth";
import { config } from "../config.ts";
import type { LinkQueue } from "../ingest/linkQueue.ts";
import type { Embedder } from "../embeddings/ollama.ts";
import type { VectorStore } from "../vectorstore/qdrant.ts";

export interface AdminDeps {
  store: Pick<VectorStore, "clear" | "ensureCollection">;
  embedder: Pick<Embedder, "dim">;
}

interface LinksBody {
  urls?: unknown;
  replace?: boolean;
}

const MAX_LINKS = 500;

const emptyBody = (): LinksBody => ({});

const isWebLink = (value: unknown): value is string => {
  if (typeof value !== "string" || !URL.canParse(value)) return false;
  const { protocol } = new URL(value);
  return protocol === "http:" || protocol === "https:";
};

export const adminGuard = (password: string = config.api.adminPassword): MiddlewareHandler => {
  if (password === "") {
    return async (context) => context.json({ error: "admin is disabled: set ADMIN_PASSWORD" }, 403);
  }
  return bearerAuth({ token: password });
};

export const createAdminRoutes = (deps: AdminDeps, queue: LinkQueue): Hono => {
  const admin = new Hono();

  admin.get("/links", (context) => context.json({ jobs: queue.list() }));

  admin.post("/links", async (context) => {
    const body = (await context.req.json().catch(emptyBody)) as LinksBody;
    const urls = Array.isArray(body.urls) ? body.urls : [];
    if (urls.length === 0) return context.json({ error: "urls is required" }, 400);
    if (urls.length > MAX_LINKS) return context.json({ error: `at most ${MAX_LINKS} links per request` }, 400);
    const invalid = urls.filter((url) => !isWebLink(url));
    if (invalid.length > 0) return context.json({ error: "every link must be an http or https URL", invalid }, 400);

    if (body.replace) {
      const isBusy = queue.list().some((job) => job.status === "running" || job.status === "pending");
      if (isBusy) return context.json({ error: "links are still being ingested, try again when they finish" }, 409);
      await deps.store.clear();
      await deps.store.ensureCollection(deps.embedder.dim);
      queue.forgetFinished();
    }

    const jobs = queue.add(urls.filter(isWebLink));
    return context.json({ jobs }, 202);
  });

  return admin;
};
