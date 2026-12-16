import { describe, expect, test } from "bun:test";
import {
  assertPublicUrl,
  extensionFor,
  isPrivateAddress,
  isRemoteSource,
  loadRemoteDocument,
  loadUploadedDocument,
  type Fetcher,
  type ResolveHost,
} from "../src/ingest/remote.ts";

const PUBLIC_ADDRESS = "93.184.216.34";

const resolveTo = (address: string): ResolveHost => async () => [address];

const resolveByHost = (addresses: Record<string, string>): ResolveHost => async (hostname) => [addresses[hostname] ?? PUBLIC_ADDRESS];

const htmlPage = (): Response =>
  new Response("<html><head><title>Grain</title></head><body><h1>Storage</h1><p>Dry grain keeps.</p></body></html>", {
    headers: { "content-type": "text/html; charset=utf-8" },
  });

describe("isPrivateAddress", () => {
  test("flags loopback, private and link-local ranges", () => {
    const privateAddresses = ["127.0.0.1", "10.0.0.5", "192.168.1.10", "172.16.0.1", "172.31.255.1", "169.254.169.254", "::1", "fd00::1", "fe80::1"];
    expect(privateAddresses.filter(isPrivateAddress)).toEqual(privateAddresses);
  });

  test("lets public addresses through", () => {
    const publicAddresses = [PUBLIC_ADDRESS, "172.32.0.1", "8.8.8.8", "2606:4700::1111"];
    expect(publicAddresses.filter(isPrivateAddress)).toEqual([]);
  });
});

describe("assertPublicUrl", () => {
  test("accepts a public https link", async () => {
    const url = await assertPublicUrl("https://example.com/a", resolveTo(PUBLIC_ADDRESS));
    expect(url.href).toBe("https://example.com/a");
  });

  test("refuses other protocols", async () => {
    await expect(assertPublicUrl("file:///etc/passwd", resolveTo(PUBLIC_ADDRESS))).rejects.toThrow("only http and https");
  });

  test("refuses a name that resolves to a private address", async () => {
    await expect(assertPublicUrl("https://sneaky.example.com/", resolveTo("10.0.0.7"))).rejects.toThrow("private address");
  });

  test("refuses localhost by name", async () => {
    await expect(assertPublicUrl("http://localhost:11434/api/tags", resolveTo(PUBLIC_ADDRESS))).rejects.toThrow("private host");
  });
});

describe("extensionFor", () => {
  test("the content type decides", () => {
    expect(extensionFor("application/pdf", new URL("https://example.com/download?id=1"))).toBe(".pdf");
    expect(extensionFor("text/html; charset=utf-8", new URL("https://example.com/paper.pdf"))).toBe(".html");
  });

  test("plain text falls back to the path extension", () => {
    expect(extensionFor("text/plain", new URL("https://example.com/README.md"))).toBe(".md");
    expect(extensionFor("text/plain", new URL("https://example.com/notes"))).toBe(".txt");
  });

  test("unknown types are not supported", () => {
    expect(extensionFor("image/png", new URL("https://example.com/a.png"))).toBeUndefined();
  });
});

describe("loadRemoteDocument", () => {
  test("turns a page into a document whose source is the link", async () => {
    const fetcher: Fetcher = async () => htmlPage();
    const document = await loadRemoteDocument("https://example.com/grain#intro", { fetcher, resolveHost: resolveTo(PUBLIC_ADDRESS) });
    expect(document.sourcePath).toBe("https://example.com/grain");
    expect(document.title).toBe("Storage");
    expect(document.format).toBe("html");
    expect(document.text).toBe("# Storage\n\nDry grain keeps.");
    expect(isRemoteSource(document.sourcePath)).toBe(true);
  });

  test("does not follow a redirect to a private host", async () => {
    const requested: Array<string> = [];
    const fetcher: Fetcher = async (url) => {
      requested.push(url.href);
      return new Response(null, { status: 302, headers: { location: "http://metadata.example.com/secret" } });
    };
    const resolveHost = resolveByHost({ "metadata.example.com": "169.254.169.254" });
    await expect(loadRemoteDocument("https://example.com/start", { fetcher, resolveHost })).rejects.toThrow("private address");
    expect(requested).toEqual(["https://example.com/start"]);
  });

  test("fails on an error status", async () => {
    const fetcher: Fetcher = async () => new Response("nope", { status: 404 });
    await expect(loadRemoteDocument("https://example.com/missing", { fetcher, resolveHost: resolveTo(PUBLIC_ADDRESS) })).rejects.toThrow("fetch failed (404)");
  });
});

describe("loadUploadedDocument", () => {
  test("reads the uploaded bytes and keeps the link as the source", async () => {
    const bytes = new TextEncoder().encode("# Bins\n\nGrain can engulf a worker in seconds.");
    const document = await loadUploadedDocument({ url: "https://example.com/alerts/bins.md#top", extension: ".md", bytes });
    expect(document.sourcePath).toBe("https://example.com/alerts/bins.md");
    expect(document.format).toBe("md");
    expect(document.text).toBe("# Bins\n\nGrain can engulf a worker in seconds.");
    expect(isRemoteSource(document.sourcePath)).toBe(true);
  });

  test("fails when the file has no text", async () => {
    const upload = { url: "https://example.com/empty.txt", extension: ".txt", bytes: new Uint8Array() };
    await expect(loadUploadedDocument(upload)).rejects.toThrow("no text found at https://example.com/empty.txt");
  });
});
