import { lookup } from "node:dns/promises";
import { extname } from "node:path";
import { config } from "../config.ts";
import type { Document } from "../types.ts";
import { parseSource, SUPPORTED_EXTENSIONS } from "./loaders.ts";

export type ResolveHost = (hostname: string) => Promise<Array<string>>;

export type Fetcher = (url: URL, init: RequestInit) => Promise<Response>;

export interface UploadedSource {
  url: string;
  extension: string;
  bytes: Uint8Array;
}

export interface RemoteDeps {
  fetcher?: Fetcher;
  resolveHost?: ResolveHost;
}

const NO_DEPS: RemoteDeps = Object.freeze({});
const MAX_REDIRECTS = 5;
const USER_AGENT = "rag-link-ingest/1.0";
const REMOTE_SOURCE = /^https?:\/\//;
const PRIVATE_NAME = /(^|\.)(localhost|local|internal|lan)$/;
const PRIVATE_V4 = [/^0\./, /^10\./, /^127\./, /^169\.254\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./, /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./];
const PRIVATE_V6 = /^(::1?$|f[cd]|fe[89ab]|::ffff:)/i;

const EXTENSION_BY_TYPE: Record<string, string> = {
  "text/html": ".html",
  "application/xhtml+xml": ".html",
  "application/pdf": ".pdf",
  "text/markdown": ".md",
  "text/plain": ".txt",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
};

const resolveWithDns: ResolveHost = async (hostname) => {
  const records = await lookup(hostname, { all: true });
  return records.map((record) => record.address);
};

export const isRemoteSource = (sourcePath: string): boolean => REMOTE_SOURCE.test(sourcePath);

export const isPrivateAddress = (address: string): boolean => {
  if (address.includes(":")) return PRIVATE_V6.test(address);
  return PRIVATE_V4.some((range) => range.test(address));
};

export const assertPublicUrl = async (raw: string, resolveHost: ResolveHost = resolveWithDns): Promise<URL> => {
  if (!URL.canParse(raw)) throw new Error(`not a URL: ${raw}`);
  const url = new URL(raw);
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error(`only http and https links are accepted: ${raw}`);
  const hostname = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (PRIVATE_NAME.test(hostname)) throw new Error(`link points at a private host: ${hostname}`);
  const addresses = await resolveHost(hostname);
  if (addresses.length === 0 || addresses.some(isPrivateAddress)) {
    throw new Error(`link points at a private address: ${hostname}`);
  }
  return url;
};

export const extensionForName = (contentType: string | null, name: string): string | undefined => {
  const [mediaType = ""] = (contentType ?? "").split(";");
  const byType = EXTENSION_BY_TYPE[mediaType.trim().toLowerCase()];
  const byPath = extname(name).toLowerCase();
  if (byType === ".txt" && SUPPORTED_EXTENSIONS.has(byPath)) return byPath;
  if (byType) return byType;
  return SUPPORTED_EXTENSIONS.has(byPath) ? byPath : undefined;
};

export const extensionFor = (contentType: string | null, url: URL): string | undefined => extensionForName(contentType, url.pathname);

const titleFromUrl = (url: URL): string => {
  const segments = url.pathname.split("/").filter(Boolean);
  const last = segments.at(-1);
  return last ? decodeURIComponent(last) : url.hostname;
};

const fetchPublic = async (start: string, deps: RemoteDeps): Promise<Response> => {
  const fetcher = deps.fetcher ?? fetch;
  let target = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const url = await assertPublicUrl(target, deps.resolveHost);
    const response = await fetcher(url, {
      redirect: "manual",
      headers: { "user-agent": USER_AGENT },
      signal: AbortSignal.timeout(config.remote.timeoutMs),
    });
    const next = response.headers.get("location");
    const isRedirect = response.status >= 300 && response.status < 400 && next !== null;
    if (!isRedirect) return response;
    target = new URL(next, url).href;
  }
  throw new Error(`too many redirects: ${start}`);
};

const documentAt = async (rawUrl: string, extension: string, bytes: Uint8Array): Promise<Document> => {
  const sourceUrl = new URL(rawUrl);
  sourceUrl.hash = "";
  const document = await parseSource({
    sourcePath: sourceUrl.href,
    extension,
    fallbackTitle: titleFromUrl(sourceUrl),
    bytes,
  });
  if (!document) throw new Error(`no text found at ${rawUrl}`);
  return document;
};

export const loadRemoteDocument = async (rawUrl: string, deps: RemoteDeps = NO_DEPS): Promise<Document> => {
  const response = await fetchPublic(rawUrl, deps);
  if (!response.ok) throw new Error(`fetch failed (${response.status}): ${rawUrl}`);

  const finalUrl = new URL(response.url || rawUrl);
  const extension = extensionFor(response.headers.get("content-type"), finalUrl);
  if (!extension) throw new Error(`unsupported content type "${response.headers.get("content-type")}": ${rawUrl}`);

  const declaredBytes = Number(response.headers.get("content-length") ?? 0);
  if (declaredBytes > config.remote.maxBytes) throw new Error(`link is larger than ${config.remote.maxBytes} bytes: ${rawUrl}`);
  const bytes = await response.bytes();
  if (bytes.byteLength > config.remote.maxBytes) throw new Error(`link is larger than ${config.remote.maxBytes} bytes: ${rawUrl}`);

  return documentAt(rawUrl, extension, bytes);
};

export const loadUploadedDocument = (upload: UploadedSource): Promise<Document> => documentAt(upload.url, upload.extension, upload.bytes);
