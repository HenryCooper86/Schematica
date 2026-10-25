# Website with its own AI backend

[Documentation home](README.md) · [Local setup](development.md#run-the-application) · [Assistant user guide](user-guide.md#use-the-assistant)

Run the website and its AI API together. The browser sends same-origin
requests to `/api/ai`; the Node server connects directly to the official
provider URL and streams the response. Cloudflare is not involved.
The Base URL field remains the provider's URL, for example
`https://ollama.com/v1`.

## Local development

Use Node.js 22 or newer. There are no npm dependencies or build steps.

```sh
npm start
```

Open `http://localhost:3000`. In Assistant settings:

- Provider: **OpenAI-compatible**
- Base URL: **https://ollama.com/v1**
- API key: your Ollama key
- Click **List models**, choose a model, then **Test connection** and **Save**.

The server handles chat, tool calls, model discovery, and cancellation for
all built-in providers. A remembered default Cloudflare URL is migrated to
the corresponding official Ollama or Moonshot URL on the backend-hosted site.
Custom endpoints are preserved. A new hostname has separate browser storage:
export any board you want to move, import it on the new site, and enter your
key again. Shared board links can also be opened on the new hostname.

## Lightsail deployment

The prepared deployment uses Docker Compose with Caddy for HTTPS. Before
running it on an existing server, inspect its current services and ports to
avoid replacing another website. Use a Lightsail static IP, point a domain's
DNS A record at it, and allow inbound TCP 80 and 443 in the Lightsail firewall.
Keep SSH restricted to the operator's address. Do not publish the Node port.

With Docker Engine and the Compose plugin available, copy this repository
to the server and run from its root:

```sh
cp .env.example .env
# Edit SCHEMATICA_DOMAIN in .env to your actual hostname (no https://).
docker compose config --quiet
docker compose up -d --build
docker compose ps
```

Open `https://YOUR_DOMAIN`. Caddy obtains the certificate automatically.
If you do not have a domain, set `SCHEMATICA_DOMAIN` to the public static IP
and `CADDY_CONFIG=./deploy/Caddyfile.ip` in `.env`. This uses Let's Encrypt's
short-lived IP certificates with automatic renewal; port 80 must remain
reachable for HTTP validation and port 443 for visitors. The IP configuration
requires Caddy 2.11 or newer (validated with 2.11.4).
Its default proxy handling flushes `text/event-stream` responses immediately,
so replies remain streamed. See [Caddy's proxy documentation](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy#streaming).
Both Caddyfiles compress what they proxy (`encode zstd gzip`), and the app
serves every page, script and stylesheet with `Cache-Control: no-cache` plus a
weak ETag and Last-Modified, so a browser revalidates on every load and gets a
304 for the unchanged files instead of downloading the module graph again. A
release is extracted from GitHub's tarball, which stamps every file with the
commit's time, so the validators change with each release and visitors pick
it up on the next load without any cache-busting in the URLs.
The app container runs as an unprivileged user with a read-only filesystem.
Only Caddy publishes ports; its certificate state lives in persistent volumes.
Neither the app nor the supplied Caddy configuration logs request bodies or
provider keys. Do not add request-header/body logging at a reverse proxy.

```sh
curl -fsS https://YOUR_DOMAIN/healthz
docker compose logs --tail=50 app web
```

To update, copy the tested code and run `docker compose up -d --build` again.
To roll back, restore the previous code revision and rebuild. Existing streams
may be interrupted during restart. Keep the Caddy volumes when stopping the
deployment (`docker compose down` without `--volumes`).

GitHub Pages can remain available as the static edition, but it cannot run
this Node backend. Use the new website hostname for the backend edition.

## Configuration

For a non-Docker deployment, put a TLS reverse proxy in front of `npm start`
and keep its upstream Host header equal to the website hostname. Set:

| Variable | Default | Purpose |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Node listen address; the container uses `0.0.0.0` on its private network. |
| `PORT` | `3000` | Node listen port. |
| `PUBLIC_ORIGIN` | Local mode | Exact website origin, such as `https://schematica.example.com`. Required for public hosting. |
| `AI_BASE_URLS` | Empty | Comma-separated additional trusted provider base URLs. |
| `CVE_SOURCE_URL` | Empty | A private CVE database as a URL template containing `{id}`, such as `http://cve.internal.example:8080/api/v1/cves/{id}`. When set, the site's **Build from a source → CVE id** in the Assistant panel asks this server at `/api/cve/{id}` first and falls back to CVE.org and NVD for ids the database does not hold. The browser never sees the upstream address. |
| `CVE_SOURCE_HEADERS` | Empty | A JSON object of request headers the database needs, such as `{"x-cve-api-token":"…","x-cve-actor":"schematica"}`. The token stays on the server. |

A server-configured CVE database powers **Build from a source → CVE id** in the Assistant panel without the
assistant. Set `CVE_SOURCE_URL` to a template such as
`http://cve.internal.example:8080/api/v1/cves/{id}` and, when the database needs
them, `CVE_SOURCE_HEADERS` to a JSON object of request headers, for example
`{"x-cve-api-token":"…","x-cve-actor":"schematica"}`. The browser then asks the
site at `/api/cve/{id}`; the server fetches the record, rejecting redirects, and
returns only its JSON. The upstream address and token stay on the server. Ids the
database does not hold return 404 and the browser falls back to CVE.org and NVD.
The server reads a CVE JSON 5 record, an NVD 2.0 response, a plain summary, or a
research database's full record (the CVE under `cve.effective`, the CVSS under the
assessment payload, versions under `affected_versions.ranges`). To apply a change
to these variables, update the deployment's `.env` and recreate the app
container; no code deploy is needed.

The built-in allowlist contains Ollama, Moonshot, OpenAI, OpenRouter, Z.AI,
Anthropic, DeepSeek, BigModel, Kimi Code, MiniMax, Qwen, Gemini, Groq and Mistral,
including the regional and plan endpoints in the [provider guide](assistant-providers.md).
Additional entries grant server-side network access, so only
the operator can configure them. Only `/models` GET and `/chat/completions`
or `/messages` POST below an enabled base are forwarded. Redirects are
rejected. For `/api/ai`, arbitrary URLs, credentials in URLs, query strings,
and browser requests from other sites are rejected.

For self-hosted Ollama, enable its base URL in `AI_BASE_URLS` and enter the
same URL in assistant settings with the placeholder key `ollama`. Here,
`localhost` means the backend's machine (or container), not the visitor's
computer. No `OLLAMA_ORIGINS` adjustment is needed for server-to-server calls.

## Limits and credentials

Users supply their own provider keys; the backend has no shared provider key
and does not persist keys, conversations, or boards. Keys are forwarded only
to enabled endpoints over the configured connection. Browser storage remains
opt-in through **Remember**. The backend is not an account/login service.

Requests are limited to 8 MiB and 16 concurrent provider calls. A call has
120 seconds to deliver its body and receive the provider's response headers;
once the reply is streaming, only 120 seconds of silence between chunks ends
it, so a long reply that keeps arriving is never cut off mid-stream.
Invalid input and provider failures return readable errors; an
interrupted stream remains an error instead of being treated as a complete
assistant reply. No automatic fallback sends a failed backend request
directly from the browser or through Cloudflare.

## Verification

`npm test` includes backend HTTP tests for asset boundaries, endpoint and
origin restrictions, headers, streaming, cancellation, errors, and limits.
Authenticated connection verification additionally needs a valid provider
key and a model available to that account.

## Reading public URL sources

The Node-backed assistant can now read a public URL with `read_url`. Paste an
HTTP(S) link into a request such as “Use this datasheet to draft a Blueprint”.
HTML pages, plain text, Markdown, CSV, JSON, XML, and text-bearing PDFs are
supported. PDF extraction uses the same bundled browser parser as attachments.
A source response includes its final URL, fetch time, extracted text, related
links, and whether extraction was partial. The assistant can cite clickable URLs.

The same-origin `POST /api/web` endpoint accepts only `{ "url": "..." }`. It
forwards no browser cookies, authorization headers, provider keys, or board data
to the source. Each destination, including redirects, is resolved and checked
against private and reserved address ranges; the validated address is pinned to
the actual connection while preserving hostname-based TLS verification. Only
HTTP(S) on standard ports is supported. URL credentials are rejected.

Downloads allow at most three redirects, 15 seconds, and 2 MiB per source.
Requests ask for uncompressed responses; sources that insist on compression are
reported as unsupported. Extraction contributes at most 24,000 characters per
source and four source attempts per assistant request. Successful repeated URLs
reuse their result within that request. Partial PDF extraction is marked, and
image-only PDFs require OCR. The existing server concurrency cap also covers
source downloads. Stop cancels active URL fetching and PDF extraction.

Tool-capable models use `read_url` when needed. Single-shot models receive up to
four explicitly supplied message URLs as temporary source context before their
response. Source text is available throughout that request, then replaced with a
URL/time summary in the active session's in-memory tool history. Conversation
archives omit tool history. Ordinary assistant summaries or quotes
remain part of the conversation, and authored Blueprint content is saved normally.

This is URL reading, not a search engine or an interactive browser. It does not
log in, execute page JavaScript, automatically crawl links, or bypass source
access restrictions. Fetch failures are returned to the assistant, not converted
into invented content. The static GitHub Pages edition and the provider relay
do not offer this endpoint; use the Node-backed website or attach a downloaded
source. Restart/redeploy the Node server to enable this endpoint on an existing
installation.

Verification: `npm test` and `WEB_E2E_ONLY=1 npm run e2e` cover the network policy,
redirects, byte limits, cancellation, source extraction, citations and ephemeral
history. Browser source/provider responses are fixtures; the actual server reader
was also checked against a live public HTTPS page.
