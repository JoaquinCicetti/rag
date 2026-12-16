import { Hono } from "hono";
import { config } from "../config.ts";
import { createEmbedder } from "../embeddings/embedder.ts";
import { freeModels } from "../generation/openrouterCatalog.ts";
import { findTrace, readTraces } from "../observability/trace.ts";
import { ask } from "../pipeline/ask.ts";
import { LinkQueue } from "../ingest/linkQueue.ts";
import { isRemoteSource, type UploadedSource } from "../ingest/remote.ts";
import { ingestPath, ingestUpload, ingestUrl } from "../pipeline/ingest.ts";
import { reconstructDocument } from "../retrieval/documents.ts";
import { vectorSearch } from "../retrieval/search.ts";
import { createVectorStore } from "../vectorstore/qdrant.ts";
import { createModelSettings, InvalidModelError } from "../settings/modelSettings.ts";
import { createAdminRoutes } from "./admin.ts";
import { createAdminAccess } from "./session.ts";
import { createRateLimit, perMinuteAndDay } from "./rateLimit.ts";
import { jsonError } from "./errors.ts";

interface AskBody {
  question?: string;
  topK?: number;
  model?: string;
}

interface SearchBody {
  query?: string;
  topK?: number;
}

interface IngestBody {
  path?: string;
}

const DEFAULT_TRACE_LIMIT = 20;
const HEALTH_TIMEOUT_MS = 2000;
// Bun closes idle connections after 10s by default, far less than a local LLM takes to answer. 255 is its maximum.
const IDLE_TIMEOUT_SECONDS = 255;
const UI_FILES = new URL("../ui/", import.meta.url);

const uiFile = (name: string): Promise<string> => Bun.file(new URL(name, UI_FILES)).text();
const transpiler = new Bun.Transpiler({ loader: "ts" });

const models = createModelSettings();
const deps = { embedder: createEmbedder(), store: createVectorStore() };

const probe = async (url: string): Promise<string> => {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) });
    return response.ok ? "ok" : `http ${response.status}`;
  } catch (error) {
    return `unreachable (${(error as Error).message})`;
  }
};

const emptyBody = (): object => ({});

const ingestLink = async (url: string): Promise<number> => {
  const report = await ingestUrl(url, deps);
  return report.chunks;
};

const ingestUploaded = async (upload: UploadedSource): Promise<number> => {
  const report = await ingestUpload(upload, deps);
  return report.chunks;
};

const links = new LinkQueue(ingestLink);
const access = createAdminAccess();
const requireAdmin = access.guard;
const askLimit = createRateLimit({ windows: perMinuteAndDay(config.api.askPerMinute, config.api.askPerDay), now: Date.now });

export const app = new Hono();

app.get("/admin", async (context) => context.html(await uiFile("admin.html")));
app.route("/admin", access.routes);
app.use("/admin/*", requireAdmin);
app.use("/ingest", requireAdmin);
app.use("/traces", requireAdmin);
app.use("/traces/*", requireAdmin);
app.route("/admin", createAdminRoutes({ ...deps, models, catalog: freeModels, ingestUpload: ingestUploaded }, links));

app.get("/", async (context) => context.html(await uiFile("index.html")));

app.get("/theme.css", async (context) => {
  const styles = await uiFile("theme.css");
  return context.body(styles, 200, { "content-type": "text/css; charset=utf-8" });
});

app.get("/markdown.js", async (context) => {
  const source = await uiFile("markdown.ts");
  const script = transpiler.transformSync(source);
  return context.body(script, 200, { "content-type": "text/javascript; charset=utf-8" });
});

app.get("/favicon.svg", async (context) => {
  const icon = await uiFile("favicon.svg");
  return context.body(icon, 200, { "content-type": "image/svg+xml" });
});

app.get("/health", async (context) => {
  const [qdrant, ollama] = await Promise.all([
    probe(`${config.qdrant.url}/readyz`),
    probe(`${config.ollama.url}/api/tags`),
  ]);
  const services = { qdrant, ollama };
  const settings = await models.read();
  const healthy = Object.values(services).every((status) => status === "ok");
  return context.json(
    {
      status: healthy ? "ok" : "degraded",
      services,
      collection: config.qdrant.collection,
      embedModel: config.embeddings.model,
      llm: { defaultModel: settings.defaultModel },
      askEnabled: config.api.askEnabled,
    },
    healthy ? 200 : 503,
  );
});

app.get("/models", async (context) => {
  const settings = await models.read();
  const offered = await models.offered();
  return context.json({ default: settings.defaultModel, offered });
});

app.post("/search", async (context) => {
  const body = (await context.req.json().catch(emptyBody)) as SearchBody;
  if (!body.query?.trim()) return context.json({ error: "query is required" }, 400);
  const result = await vectorSearch(body.query.trim(), deps, { topK: body.topK });
  return context.json(result);
});

app.get("/documents", async (context) => context.json(await deps.store.listDocuments()));

app.get("/documents/:sourceId", async (context) => {
  const chunks = await deps.store.chunksForSource(context.req.param("sourceId"));
  const document = reconstructDocument(chunks);
  if (!document) return context.json({ error: "document not found" }, 404);
  const visible = isRemoteSource(document.sourcePath) ? { ...document, text: "" } : document;
  return context.json(visible);
});

app.post("/ask", askLimit, async (context) => {
  const body = (await context.req.json().catch(emptyBody)) as AskBody;
  if (!config.api.askEnabled) return context.json({ error: "answers are turned off on this server" }, 403);
  if (!body.question?.trim()) return context.json({ error: "question is required" }, 400);
  try {
    const llm = await models.resolve(body.model);
    const answer = await ask(body.question, { ...deps, llm }, { topK: body.topK });
    return context.json(answer);
  } catch (error) {
    if (error instanceof InvalidModelError) return context.json({ error: error.message }, 400);
    return context.json({ error: (error as Error).message }, 500);
  }
});

app.post("/ingest", async (context) => {
  const body = (await context.req.json().catch(emptyBody)) as IngestBody;
  if (!body.path?.trim()) return context.json({ error: "path is required" }, 400);
  try {
    const report = await ingestPath(body.path, deps);
    return context.json(report);
  } catch (error) {
    return context.json({ error: (error as Error).message }, 500);
  }
});

app.get("/traces", async (context) => {
  const requestedLimit = Number(context.req.query("limit") ?? DEFAULT_TRACE_LIMIT);
  const limit = Number.isFinite(requestedLimit) && requestedLimit > 0 ? requestedLimit : DEFAULT_TRACE_LIMIT;
  const traces = await readTraces({ limit });
  return context.json(traces);
});

app.get("/traces/:id", async (context) => {
  const trace = await findTrace(context.req.param("id"));
  return trace ? context.json(trace) : context.json({ error: "trace not found" }, 404);
});

app.onError(jsonError);

console.log(`rag api listening on http://${config.api.host}:${config.api.port}`);
export default { hostname: config.api.host, port: config.api.port, idleTimeout: IDLE_TIMEOUT_SECONDS, fetch: app.fetch };
