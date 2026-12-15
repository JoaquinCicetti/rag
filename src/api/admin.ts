import { Hono } from "hono";
import type { LinkQueue } from "../ingest/linkQueue.ts";
import type { Embedder } from "../embeddings/ollama.ts";
import type { VectorStore } from "../vectorstore/qdrant.ts";
import type { CatalogModel } from "../generation/openrouterCatalog.ts";
import { InvalidModelError, type ModelSettings } from "../settings/modelSettings.ts";

export interface AdminDeps {
  store: Pick<VectorStore, "clear" | "ensureCollection">;
  embedder: Pick<Embedder, "dim">;
  models: Pick<ModelSettings, "read" | "save">;
  catalog: () => Promise<Array<CatalogModel>>;
}

interface CatalogResult {
  catalog: Array<CatalogModel>;
  catalogError?: string;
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

const loadCatalog = async (deps: AdminDeps): Promise<CatalogResult> => {
  try {
    const catalog = await deps.catalog();
    return { catalog };
  } catch (error) {
    return { catalog: [], catalogError: (error as Error).message };
  }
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

  admin.get("/models", async (context) => {
    const settings = await deps.models.read();
    const catalog = await loadCatalog(deps);
    return context.json({ ...settings, ...catalog });
  });

  admin.put("/models", async (context) => {
    const body: unknown = await context.req.json().catch(emptyBody);
    try {
      const settings = await deps.models.save(body);
      return context.json(settings);
    } catch (error) {
      if (error instanceof InvalidModelError) return context.json({ error: error.message }, 400);
      throw error;
    }
  });

  return admin;
};
