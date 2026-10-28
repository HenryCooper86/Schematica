# Current Lightsail deployment

[Documentation home](README.md) · [Backend setup](backend.md)

- Website: https://bionicloud.net
- Static IP: `18.226.225.37`
- SSH user: `ubuntu`
- OS: Ubuntu 24.04 LTS, 2 GB RAM
- Active release: `/opt/schematica/current`
- Release directory: resolved by `readlink -f /opt/schematica/current`
- Docker Compose project: `schematica`
- Initial deployment documented: 2026-09-15
- Previous deployment-workflow verification: `4f59918`, 2026-10-07; CI, Pages and Lightsail passed.
- Latest deployment: `9911a89`, 2026-10-28, on the Node 24 image; CI, Lightsail and Pages passed and both sites were verified with `scripts/verify-release.mjs`.
- Read-only verification on 2026-10-15: production health and selected production/Pages asset hashes matched committed revision `bcfdb2d`; Pages' revision marker matched too. No deployment was performed, and uncommitted audit fixes are not implied to be live.

GitHub Actions deploys a successful `CI` push run on `main` through
[the Lightsail workflow](../.github/workflows/lightsail.yml). The server separately
checks that the requested hash is still `main` and that its latest CI run succeeded.
It checks again after building/testing, before activation. Each release's `REVISION`
file records the full hash. GitHub Pages publishes from `main` separately through
[the Pages workflow](../.github/workflows/pages.yml), with GitHub Actions selected
as its publishing source. Its `revision.json` records the published commit. All
three workflows use the explicit Ubuntu 22.04 runner pool after the default pool
left builds queued without assigning a runner on 15 September 2026.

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

The helper builds the app and runs Node tests inside the unprivileged application
container before replacing live containers. Compose health checks, public HTTPS
health, and a served application-file hash must pass before the `current` symlink
changes. An activation/health failure restores the retained previous image and
configuration without rebuilding. Caddy volumes are retained throughout.

Server command changes require an operator to reinstall that file, root-owned
and mode `0755`, using the administrative SSH identity. Preserve the old helper
and install the replacement atomically before enabling the updated workflow;
repository pushes do not rewrite the restricted entry point. Python 3.12 or newer is required
for safe tar extraction. A host lock and workflow concurrency prevent overlapping
deployments. The helper keeps every release directory and rollback image it
makes; prune them after each deployment as described under
[Keep only the latest](#keep-only-the-latest).

The deployment's `.env` sets `SCHEMATICA_DOMAIN=bionicloud.net` and
`CADDY_CONFIG=./deploy/Caddyfile`. To let the CVE explainer use a private CVE
database, add `CVE_SOURCE_URL` (a `{id}` template) and, if needed,
`CVE_SOURCE_HEADERS` (a JSON object of request headers) to the same `.env`, then
recreate the app container with `docker compose --env-file .env up -d app` from
the current release directory. The token stays on the server and out of Git. DNS points to the Lightsail static IP above.
Caddy manages the domain's trusted HTTPS certificate and automatic renewal.
Keep inbound TCP 80 and 443 enabled and the static IP attached to this instance.
The previous IP-based configuration is saved on the server in
`.env.before-domain-20260910` for rollback.

The provider Base URL for Ollama remains `https://ollama.com/v1`;
no Cloudflare Worker is involved.

## Operations

After connecting over SSH:

```sh
cd /opt/schematica/current
sudo docker compose -p schematica ps
sudo docker compose -p schematica logs --tail=50 app web
```

Public health check:

```sh
curl -fsS https://bionicloud.net/healthz
```

Do not remove the Caddy data volume: it holds the ACME account and renewable
certificate state. See [backend.md](backend.md) for deployment and update
instructions. Export/import boards when moving from a static copy of the
application or the former IP address; browser storage is separate for each
address.

Deployment verification covered public HTTPS, the app health check, browser
loading, and live Ollama model listing through the backend. A real chat still
requires the user's provider key, entered in the website's assistant settings.

## Keep only the latest

After every successful deployment, remove everything the new release
superseded, on both sides. Nothing older than the current release and its
rollback image is kept.

On GitHub, list the deployment records and artifacts, keep the records for the
current commit, mark each older record inactive, then delete it; delete older
artifacts (failure evidence from earlier runs and previous Pages packages):

```sh
gh api repos/HenryCooper86/Schematica/deployments --jq '.[] | "\(.id) \(.environment) \(.sha[0:7])"'
gh api -X POST repos/HenryCooper86/Schematica/deployments/<id>/statuses -f state=inactive
gh api -X DELETE repos/HenryCooper86/Schematica/deployments/<id>
gh api repos/HenryCooper86/Schematica/actions/artifacts --jq '.artifacts[] | "\(.id) \(.name) \(.workflow_run.head_sha[0:7])"'
gh api -X DELETE repos/HenryCooper86/Schematica/actions/artifacts/<id>
```

On the server, remove every release directory except the current one and every
rollback image except the newest. The rollback tag carries the commit it was
made for and holds the image that commit replaced, so the tag that matches the
current `REVISION` is the newest and the one to keep; it is the previous
release's image, for manual recovery.

```sh
cur=$(readlink -f /opt/schematica/current)
for d in /opt/schematica/releases/*/; do [ "${d%/}" = "$cur" ] || sudo rm -rf -- "${d%/}"; done
keep=$(cut -c1-12 "$cur/REVISION")
sudo docker images --format '{{.Repository}}:{{.Tag}}' | grep '^schematica-rollback:' | grep -v ":$keep\$" | xargs -r sudo docker rmi
ls -1 /opt/schematica/releases; sudo docker images | grep schematica-rollback
```

Then confirm the live sites with `node scripts/verify-release.mjs https://bionicloud.net/ --health`
and, while Pages is enabled, `node scripts/verify-release.mjs <pages-url> --pages`.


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
deployment is unaffected, and bionicloud.net remains the only published site.
The Deploy Pages workflow is therefore disabled (`gh workflow disable
pages.yml`, 2026-10-28) so that pushes do not leave failed runs behind. After
moving to a plan that allows private Pages, create the site with
`gh api -X POST repos/HenryCooper86/Schematica/pages -f build_type=workflow`
and run `gh workflow enable pages.yml`; the next CI success then publishes. Changing the repository's visibility is an
explicit owner decision, not an automated recovery step.

For emergency recovery, use the administrative SSH key, inspect `REVISION` and
Compose logs, then bring up the desired previous release with its retained image.
The automatic rollback tag is `schematica-rollback:<attempted-commit-first-12>`.
Do not assume the mutable `schematica-app` tag is the previous image after a failed
build/test attempt. Preserve `.env` and the Caddy data/config volumes.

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
