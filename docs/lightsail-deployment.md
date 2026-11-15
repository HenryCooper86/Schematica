# Current Lightsail deployment

[Documentation home](README.md) · [Backend setup](backend.md)

- Website: https://schematica.bionicloud.net
- Static IP: `18.226.225.37`
- SSH user: `ubuntu`
- OS: Ubuntu 24.04 LTS, 2 GB RAM
- Active release: `/opt/schematica/current`
- Release directory: resolved by `readlink -f /opt/schematica/current`
- Docker Compose project: `schematica` (named in `compose.yaml` and passed as `-p schematica`)
- Initial deployment documented: 2026-09-15
- Deployed commit: `/opt/schematica/current/REVISION` on the server, or the
  latest successful run of the Lightsail workflow in GitHub Actions. This page
  does not record it, because every successful push to `main` changes it.
- schematica.bionicloud.net is the only published site. The GitHub Pages copy is switched
  off (see [Deployment recovery](#deployment-recovery-and-credential-rotation)).

GitHub Actions deploys a successful `CI` push run on `main` through
[the Lightsail workflow](../.github/workflows/lightsail.yml). The server separately
checks that the requested hash is still `main` and that its latest CI run succeeded.
It checks again after building/testing, before activation. Each release's `REVISION`
file records the full hash. [The Pages workflow](../.github/workflows/pages.yml)
is kept but disabled: the repository is private and the plan does not include
private Pages. All workflows use the explicit Ubuntu 22.04 runner pool after
the default pool left builds queued without assigning a runner on 15 September
2026. Every action is pinned to a full commit hash with its version in a comment.

The workflow uses a dedicated SSH key with a forced deployment command, no shell,
no forwarding, and a pinned server host key. The operator's administrative key is
not stored in GitHub. Repository secrets are `LIGHTSAIL_DEPLOY_KEY` and
`LIGHTSAIL_KNOWN_HOSTS`; the environment is `lightsail-production`.

The repository is private. The delivery helper downloads the commit with the
workflow's own token, so no extra credential is needed (it works for a public
repository too). The job needs only `contents: read` and
`actions: read`. It sends its short-lived `github.token` and the full commit hash
as one bounded, newline-terminated JSON object over encrypted SSH stdin, followed
by EOF. The token is not a command-line argument, persistent server credential,
repository secret, file, or container environment variable. The previous
plaintext-hash stdin protocol is no longer accepted.

The root-owned `/usr/local/sbin/schematica-deploy` is installed from
[lightsail-release.py](../deploy/lightsail-release.py). It reads commit/CI metadata
and downloads the exact full commit through GitHub's authenticated archive API.
Only HTTPS destinations on `api.github.com` and `codeload.github.com` are allowed;
authorization is not forwarded on redirects. Archive roots must consistently
match the owner/repository and either the full requested hash (private signed
archive) or its seven-character abbreviation (public archive). Safe extraction
is limited to regular files and directories.

The helper builds the app with `--pull`, so each release starts from the current
`node:24-bookworm-slim` patch release, and pulls the current `caddy:2-alpine`
before activation. It runs the Node tests inside the unprivileged application
container before replacing live containers. Compose health checks, public HTTPS
health, and a served application-file hash must pass before the `current` symlink
changes. Before building, it tags the running app and Caddy images as
`schematica-rollback:<attempted-commit-12>` and
`schematica-rollback-web:<attempted-commit-12>`; an activation/health failure
restores both, with the previous release's configuration, without rebuilding.
Caddy volumes are retained throughout.

A release directory that never went live, or whose activation was rolled back
to a healthy previous release, is deleted, so a failed attempt never becomes a
rollback target (if the rollback itself fails, the directory stays for
inspection). After a healthy activation the helper points
`/opt/schematica/previous` at the release that was live before, then prunes:
it keeps the current and that previous release directory and the newest rollback images (the ones tagged
with the live commit, which hold what it replaced), removes older release
directories and rollback images, then runs `docker image prune --force` and
`docker builder prune --force`. A failed prune prints a warning and leaves the
new release live.

Server command changes require an operator to reinstall that file, root-owned
and mode `0755`, using the administrative SSH identity. Preserve the old helper
and install the replacement atomically before enabling the updated workflow;
repository pushes do not rewrite the restricted entry point. Python 3.12 or newer is required
for safe tar extraction. A host lock and workflow concurrency prevent overlapping
deployments. See [Reinstall the deployment helper](#reinstall-the-deployment-helper).

The deployment's `.env` sets `SCHEMATICA_DOMAIN=schematica.bionicloud.net` and
`CADDY_CONFIG=./deploy/Caddyfile`. The CVE explainer's private database is
`CVE_SOURCE_URL` (a `{id}` template) plus `CVE_SOURCE_HEADERS` (a JSON object of
request headers holding the token) in the same `.env`; see
[Rotate the CVE token](#rotate-the-cve-token-or-change-the-cve-source). Each
deployment copies `.env` from the live release, so an edit there carries
forward. The token stays on the server and out of Git. Use an `https://`
source unless it is on the same host or private network: the token travels in a
request header. DNS points to the Lightsail static IP above.
Caddy manages the domain's trusted HTTPS certificate and automatic renewal.
Keep inbound TCP 80 and 443 enabled and the static IP attached to this instance.
The previous IP-based configuration is saved on the server in
`.env.before-domain-20260910` for rollback.

The provider Base URL for Ollama remains `https://ollama.com/v1`;
no Cloudflare Worker is involved.

### Production hostname migration

On 15 November 2026, production moved from `bionicloud.net` to
`schematica.bionicloud.net`. The new A record points to the same static IP.
The live `.env` hostname sets both Caddy's certificate name and the app's
`PUBLIC_ORIGIN`; recreate both services after changing it, preserving the
running images and Caddy volumes. Caddy obtained a Let's Encrypt certificate
for the new hostname and manages its renewal automatically.

The root-owned deployment helper must also be reinstalled when its public
health and asset-check URLs change; updating GitHub alone does not update it.
The GitHub repository homepage and production environment URL use the new
hostname too. The former apex domain has no A record at migration time, so
old links cannot redirect unless its DNS and server routing are restored.

Browser-local projects, revisions, and settings belong to each origin. Export
boards from the old origin and import them at the new one; a hostname change
does not transfer browser storage. Keep the old browser data until needed
boards have been recovered. A redirect alone would not transfer that data.

## Operations

After connecting over SSH:

```sh
cd /opt/schematica/current
sudo docker compose -p schematica ps
sudo docker compose -p schematica logs --tail=50 app web
```

Public health check:

```sh
curl -fsS https://schematica.bionicloud.net/healthz
```

### Read the logs

Both containers log to Docker's JSON files (10 MB × 3 each, rotated).

- `app` prints one line per upstream failure, never a key, token, URL path or
  query: `… cve source unreachable (ECONNREFUSED)`, `… cve source answered 500`,
  `… ai api.openai.com answered 401`, `… web example.com 502 Source returned
  HTTP 403…`, and the first refusal of a client that hit a rate limit
  (`… web rate limited 203.0.113.7`).
- `web` (Caddy) prints one JSON access line per request with the
  `Authorization`, `X-Api-Key`, `Cookie` and `Proxy-Authorization` headers
  deleted.

```sh
cd /opt/schematica/current
sudo docker compose -p schematica logs --since 1h app
sudo docker compose -p schematica logs --since 1h --no-log-prefix web | grep '"http.log.access' | tail -20
# With jq installed: client, method, path, status
sudo docker compose -p schematica logs --since 1h --no-log-prefix web | grep '"http.log.access' \
  | jq -r '[.request.client_ip, .request.method, .request.uri, .status] | @tsv' | sort | uniq -c | sort -rn | head
```

The CVE proxy's own check, from the server (prints only the status or the
error code):

```sh
sudo docker exec schematica-app-1 node -e "fetch(process.env.CVE_SOURCE_URL.replace('{id}','CVE-2021-44228'),{headers:JSON.parse(process.env.CVE_SOURCE_HEADERS||'{}')}).then(r=>console.log(r.status),e=>console.log(e.cause?.code||e.name))"
curl -sS -o /dev/null -w '%{http_code}\n' -H 'x-schematica-client: 1' https://schematica.bionicloud.net/api/cve/CVE-2021-44228
```

While the database is down, browsers fall back to CVE.org and NVD.

### Rotate the CVE token or change the CVE source

The edit is made in the live release's `.env`; the next deployment copies it.
Recreate only the app container, from the image it is running now (the
mutable `schematica-app` tag can hold an untested build after a failed deploy):

```sh
cd "$(readlink -f /opt/schematica/current)"
sudoedit .env    # change CVE_SOURCE_HEADERS (the token) or CVE_SOURCE_URL
sudo docker tag "$(sudo docker inspect schematica-app-1 --format '{{.Image}}')" schematica-live:current
printf 'services:\n  app:\n    image: schematica-live:current\n    pull_policy: never\n' | sudo tee /opt/schematica/live-image.yaml >/dev/null
sudo docker compose -p schematica --env-file .env -f compose.yaml -f /opt/schematica/live-image.yaml up -d --no-build --wait app
curl -sS -o /dev/null -w '%{http_code}\n' -H 'x-schematica-client: 1' https://schematica.bionicloud.net/api/cve/CVE-2021-44228   # expect 200
```

To switch the database off, delete both `CVE_SOURCE_*` lines and run the same
commands; the explainer then uses CVE.org and NVD only.

Do not remove the Caddy data volume: it holds the ACME account and renewable
certificate state. See [backend.md](backend.md) for deployment and update
instructions. Export/import boards when moving from a static copy of the
application or the former IP address; browser storage is separate for each
address.

Deployment verification covered public HTTPS, the app health check, browser
loading, and live Ollama model listing through the backend. A real chat still
requires the user's provider key, entered in the website's assistant settings.

## Keep only the latest

The helper prunes the server after each healthy deployment (see above): the
current and previous release directories and the newest rollback images stay.
To check:

```sh
ls -1 /opt/schematica/releases; sudo docker images | grep schematica-rollback; df -h /
```

On GitHub, list the deployment records and artifacts, keep the records for the
current commit, mark each older record inactive, then delete it; delete older
artifacts (failure evidence from earlier runs):

```sh
gh api repos/HenryCooper86/Schematica/deployments --jq '.[] | "\(.id) \(.environment) \(.sha[0:7])"'
gh api -X POST repos/HenryCooper86/Schematica/deployments/<id>/statuses -f state=inactive
gh api -X DELETE repos/HenryCooper86/Schematica/deployments/<id>
gh api repos/HenryCooper86/Schematica/actions/artifacts --jq '.artifacts[] | "\(.id) \(.name) \(.workflow_run.head_sha[0:7])"'
gh api -X DELETE repos/HenryCooper86/Schematica/actions/artifacts/<id>
```

Then confirm the live site with `node scripts/verify-release.mjs https://schematica.bionicloud.net/ --health`.


## Deployment recovery and credential rotation

A failed workflow is visible in GitHub Actions. Fix the problem and rerun CI for
the current `main` commit; successful CI triggers deployment again. Superseded
commits are rejected instead of replacing a newer release.

If GitHub refuses to start CI jobs because of payment or spending limits, restore
Actions billing in the account settings, then rerun CI for the current `main`.
Neither the deployment workflow nor the server helper bypasses unsuccessful CI.
GitHub Pages must be configured to publish with GitHub Actions. The repository
is private, and Pages for a private repository needs an eligible paid plan;
without one the Pages workflow fails at `configure-pages` while the Lightsail
deployment is unaffected, and schematica.bionicloud.net remains the only published site.
The Deploy Pages workflow is therefore disabled (`gh workflow disable
pages.yml`, 2026-10-28) so that pushes do not leave failed runs behind. After
moving to a plan that allows private Pages, create the site with
`gh api -X POST repos/HenryCooper86/Schematica/pages -f build_type=workflow`
and run `gh workflow enable pages.yml`; the next CI success then publishes. Changing the repository's visibility is an
explicit owner decision, not an automated recovery step.

### Roll back to the previous release

A deployment that fails its checks rolls itself back. To roll back one that
passed but misbehaves, use the administrative SSH key. The release that was live
before (`/opt/schematica/previous`) and the rollback images tagged with the
live commit (they hold what that commit replaced) are kept by the prune:

```sh
cur=$(readlink -f /opt/schematica/current)
prev=$(readlink -e /opt/schematica/previous) && [ "$prev" != "$cur" ] || echo 'No previous release recorded; stop here'
tag=$(cut -c1-12 "$cur/REVISION")
cat "$prev/REVISION"; sudo docker images | grep "$tag"     # confirm the target and both images
sudo cp -p "$cur/.env" "$prev/.env"                          # keep any token rotated since
printf 'services:\n  app:\n    image: schematica-rollback:%s\n    pull_policy: never\n  web:\n    image: schematica-rollback-web:%s\n    pull_policy: never\n' "$tag" "$tag" \
  | sudo tee /opt/schematica/rollback.yaml >/dev/null
cd "$prev"
sudo docker compose -p schematica --env-file .env -f compose.yaml -f /opt/schematica/rollback.yaml up -d --no-build --wait
sudo ln -sfn "$prev" /opt/schematica/current.new && sudo mv -T /opt/schematica/current.new /opt/schematica/current
sudo rm /opt/schematica/previous     # the bad release must not become the next rollback target
curl -fsS https://schematica.bionicloud.net/healthz
```

Then revert or fix the commit on `main`; the next successful CI run deploys
it normally. Do not rerun CI for the bad commit: it is still `main`, so the
helper would deploy it again. Do not assume the mutable `schematica-app` tag is
the previous image after a failed build/test attempt. Preserve `.env` and the
Caddy data/config volumes. (Rollback images made before the helper started
tagging Caddy have no `schematica-rollback-web` tag; drop the `web` lines from
`rollback.yaml` for those.)

### Reinstall the deployment helper

`/usr/local/sbin/schematica-deploy` is a root-owned copy; pushes never update
it. After a change to `deploy/lightsail-release.py` is on `main`, install it
from a checkout of that commit with the administrative SSH identity, keeping
the old copy:

```sh
scp deploy/lightsail-release.py ubuntu@18.226.225.37:/tmp/schematica-deploy.new
ssh ubuntu@18.226.225.37 'set -e
  sudo cp -p /usr/local/sbin/schematica-deploy /usr/local/sbin/schematica-deploy.previous
  sudo install -o root -g root -m 0755 /tmp/schematica-deploy.new /usr/local/sbin/schematica-deploy.next
  sudo /usr/bin/python3 -c "import ast,sys; ast.parse(open(sys.argv[1]).read())" /usr/local/sbin/schematica-deploy.next
  sudo mv -f /usr/local/sbin/schematica-deploy.next /usr/local/sbin/schematica-deploy
  rm -f /tmp/schematica-deploy.new'
```

To undo: `sudo mv -f /usr/local/sbin/schematica-deploy.previous /usr/local/sbin/schematica-deploy`.

To rotate the deployment key, generate a new Ed25519 key, append its public key to
`ubuntu`'s `authorized_keys` with the exact restriction:

```text
restrict,command="sudo -n /usr/local/sbin/schematica-deploy" ssh-ed25519 …
```

Update `LIGHTSAIL_DEPLOY_KEY` through GitHub's secret input, verify one deployment,
then remove only the superseded key entry. Keep host verification enabled; update
`LIGHTSAIL_KNOWN_HOSTS` only after independently verifying a server key change.

The event and revision checks follow GitHub's
[workflow_run documentation](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#workflow_run)
and [workflow-run API](https://docs.github.com/en/rest/actions/workflow-runs).
