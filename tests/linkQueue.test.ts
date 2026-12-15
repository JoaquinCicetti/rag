import { describe, expect, test } from "bun:test";
import { LinkQueue } from "../src/ingest/linkQueue.ts";

describe("LinkQueue", () => {
  test("ingests links in order and records the chunk count", async () => {
    const seen: Array<string> = [];
    const queue = new LinkQueue(async (url) => {
      seen.push(url);
      return 3;
    });
    queue.add(["https://a.example", "https://b.example"]);
    await queue.idle();
    expect(seen).toEqual(["https://a.example", "https://b.example"]);
    expect(queue.list()).toEqual([
      { url: "https://a.example", status: "done", chunks: 3 },
      { url: "https://b.example", status: "done", chunks: 3 },
    ]);
  });

  test("a failed link keeps its error and does not stop the rest", async () => {
    const queue = new LinkQueue(async (url) => {
      if (url.includes("bad")) throw new Error("fetch failed (404)");
      return 1;
    });
    queue.add(["https://bad.example", "https://good.example"]);
    await queue.idle();
    expect(queue.list()).toEqual([
      { url: "https://bad.example", status: "failed", error: "fetch failed (404)" },
      { url: "https://good.example", status: "done", chunks: 1 },
    ]);
  });

  test("adding a finished link again re-ingests it", async () => {
    let runs = 0;
    const queue = new LinkQueue(async () => ++runs);
    queue.add(["https://a.example"]);
    await queue.idle();
    queue.add(["https://a.example"]);
    await queue.idle();
    expect(queue.list()).toEqual([{ url: "https://a.example", status: "done", chunks: 2 }]);
  });

  test("forgetFinished drops done and failed links", async () => {
    const queue = new LinkQueue(async () => 1);
    queue.add(["https://a.example"]);
    await queue.idle();
    queue.forgetFinished();
    expect(queue.list()).toEqual([]);
  });
});
