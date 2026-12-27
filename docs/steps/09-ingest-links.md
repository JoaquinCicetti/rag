# Step 9 (partial): ingest by link

Objective: fill the index from public links instead of local files, from a browser, so a hosted copy can be pointed at a new topic without touching the server. The files are not kept; the link is the source.

## Options

**What is kept after ingesting.**

| Option | Pros | Cons |
| --- | --- | --- |
| The downloaded file, in object storage | Re-chunk and re-embed without fetching again | Stores other people's documents; needs MinIO running |
| Only the chunks, with the link as the source | Nothing to store or clean up; the index is the only state | Changing the chunking means fetching every link again |

Only the chunks are kept. A citation points at the link, and re-ingesting is one request.

**Who may ingest.**

| Option | Pros | Cons |
| --- | --- | --- |
| Anyone | No friction for a demo | Anyone can fill the disk or make the server fetch anything |
| One admin password | One line of configuration | One shared secret, no per-user history |
| Accounts and roles | The real answer for many users | Far more than one maintainer needs |

One admin password. The page at `/admin` asks for it once and keeps a 12-hour session in an HTTP-only cookie, so the browser never stores the password itself; five wrong attempts in 15 minutes lock that visitor out. Scripts can still send it as a bearer token, and a wrong token counts as an attempt. With `ADMIN_TOTP_SECRET` set, signing in also asks for a code from an authenticator app and the bearer token is refused: a script signs in at `POST /admin/login` with `password` and `code`, and keeps the cookie. With no `ADMIN_PASSWORD` set, the admin routes refuse every request.

**How a batch of links is processed.**

| Option | Pros | Cons |
| --- | --- | --- |
| Inside the request | Simplest | A hundred links outlive any HTTP timeout |
| A queue in memory, one link at a time | No new service; status is visible while it runs | Pending links are lost on a restart |
| A durable queue in Postgres | Survives restarts, can run on a worker | A second moving part before it is needed |

A queue in memory. Finished links are not lost on a restart, because they are in the index; only the ones still waiting are, and sending the list again is cheap.

## Decisions

**A link is a source like any other.** `sourcePath` is the URL (without `#fragment`) and `sourceId` is its hash, so ingesting the same link twice replaces its chunks instead of duplicating them. The format comes from the response's content type, with the path extension as a fallback for `text/plain`.

**The parsers read bytes, not paths.** `parseSource` in `src/ingest/loaders.ts` takes bytes and an extension. Local files and links go through the same HTML, PDF, DOCX and text parsers.

**The server refuses to fetch private addresses.** A server that fetches any URL it is given can be pointed at its own network: the model server, the vector database, a cloud metadata endpoint. Before each request, and again on every redirect, the host name is resolved and refused if any address is loopback, private or link-local. Only `http` and `https` are accepted. What this does not cover: a host that answers with a public address when checked and a private one a moment later.

**Some sites refuse the fetch.** A server in a datacenter that says who it is gets a 403 from sites that block automated clients (osha.gov did, for every PDF). The app does not pretend to be a browser to get past that. Instead `POST /admin/uploads` takes a file and the link it came from: a person downloads the file in a browser, the bytes go through the same parsers, and the document is stored under the link exactly as if it had been fetched. The file is not kept. The cost is that the server takes the uploader's word that the file is what the link serves.

**Limits.** 20 MB per link (`REMOTE_MAX_BYTES`), 30 s per request (`REMOTE_TIMEOUT_MS`), 5 redirects, 500 links per request. An uploaded file has the same 20 MB limit.

**Changing topic is one request.** `POST /admin/links` with `replace: true` empties the index and queues the new list. It is refused while links are still being ingested, so a late chunk from the old topic cannot land in the new index.

**Linked documents are not republished.** For a link, `GET /documents/:sourceId` returns the title and the chunk positions without the text. The UI shows the retrieved passage and a link to the original.

**The rest of the API closed too.** `POST /ingest` (which reads any path on the server) and `/traces` (which hold every question asked) now need the admin password. `ASK_ENABLED=false` turns off `/ask` for a server too small to answer everyone.

## Result

Checked against a running server with the local models:

| Link | Format | Chunks |
| --- | --- | --- |
| `en.wikipedia.org/wiki/Retrieval-augmented_generation` | html | 40 |
| `arxiv.org/pdf/2005.11401` | pdf | 94 |
| `http://localhost:11434/api/tags` | | refused: private host |

Searching "how does RAG combine parametric and non-parametric memory?" returned three passages from the arXiv paper. A request with a wrong password got a 401, and `replace` left only the new link in the index.

Open:

- A PDF with no title in its text is named after the last part of its link (`2005.11401`).
- Nothing limits how often the public routes are called. That belongs to the proxy in front.
- Pending links do not survive a restart.

## Use

```bash
ADMIN_PASSWORD=choose-one bun run dev
```

Open `http://localhost:3000/admin`, sign in and paste one link per line. Or over the API:

```bash
curl -s localhost:3000/admin/links -H "authorization: Bearer $ADMIN_PASSWORD" \
  -H 'content-type: application/json' \
  -d '{"urls": ["https://arxiv.org/pdf/2005.11401"], "replace": true}'
curl -s localhost:3000/admin/links -H "authorization: Bearer $ADMIN_PASSWORD"   # status of every link
```
