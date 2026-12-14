# Running CI and the deploy on a self-hosted runner

CI and the Lightsail deploy run on GitHub's hosted Ubuntu 22.04 runners by
default. When the hosted pool is not available, three repository variables move
them to a runner you host, with no commit and no change to the server's rule:
the server still deploys only a revision at `main` whose latest `CI` run
succeeded.

| Variable | Value | Effect |
| --- | --- | --- |
| `CI_RUNNER` | a JSON list of the runner's labels, e.g. `["self-hosted","Linux","ARM64","schematica-ci"]` | Both `CI` jobs run there. |
| `CI_CHROME_PATH` | the absolute path of Chrome or Chromium on that runner | Used as `CHROME_PATH`; the default is `/usr/bin/google-chrome`. |
| `CI_FIREFOX_PATH` | the absolute path of Firefox on that runner | Used as `FIREFOX_PATH`. `geckodriver` must be on the runner's `PATH`. |
| `DEPLOY_RUNNER` | a JSON list of labels, as above | The `Deploy Lightsail` job runs there. |

Set them under **Settings → Secrets and variables → Actions → Variables**, or:

```sh
gh variable set CI_RUNNER --body '["self-hosted","Linux","ARM64","schematica-ci"]'
gh variable set CI_CHROME_PATH --body '/home/<runner user>/.cache/ms-playwright/chromium-1194/chrome-linux/chrome'
gh variable set CI_FIREFOX_PATH --body '/opt/firefox/firefox'
gh variable set DEPLOY_RUNNER --body '["self-hosted","Linux","ARM64","schematica-ci"]'
```

**In a public repository, a self-hosted runner can run a stranger's code.** A pull
request from a fork brings its own copy of the workflow, so the `if` in `ci.yml`
cannot stop it. Set **Settings → Actions → General → Approval for running fork pull
request workflows** to *Require approval for all external contributors*, read the
workflow changes before you approve a run, and remove the runner when it is not needed.
Standard hosted runners are free for public repositories.

To go back to hosted runners, delete the variables (`gh variable delete CI_RUNNER`, and so on).

## What the runner must provide

On a hosted runner the workflow installs Python, the CJK fonts and the browsers.
On a self-hosted one it skips those steps and checks that they are already
there, so the runner needs:

- Ubuntu 22.04 or later, with the Actions runner registered under the labels in `CI_RUNNER`, running as an ordinary user (Chrome will not start as root).
- Node.js 24 and Python 3.12 or later on `PATH`. Ubuntu 22.04's own Python is 3.10.
- `fontconfig` and a Simplified Chinese font, such as the `fonts-noto-cjk` package: the report PDF checks render Chinese.
- Chrome or Chromium, at `CI_CHROME_PATH`. Google publishes no Chrome for ARM64 Linux; Chromium is used there.
- Firefox at `CI_FIREFOX_PATH`, and `geckodriver` on `PATH`.
- For the deploy job: `python3` and `ssh`.

### An ARM64 Ubuntu 22.04 machine

These commands were run on `ubuntu:22.04` for `linux/arm64` on 2026-11-19.
Python 3.12 and the Actions runner itself are not in them.

```sh
# As root: system packages, Node 24 and the libraries the browsers need.
apt-get update
apt-get install -y curl ca-certificates xz-utils fontconfig fonts-noto-cjk \
  libgtk-3-0 libdbus-glib-1-2 libasound2 libx11-xcb1
curl -fsSL https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt -o /tmp/sums
node_tgz=$(awk '/linux-arm64.tar.xz/{print $2}' /tmp/sums)
curl -fsSL "https://nodejs.org/dist/latest-v24.x/$node_tgz" -o "/tmp/$node_tgz"
(cd /tmp && grep " $node_tgz" sums | sha256sum -c -)
tar -xJf "/tmp/$node_tgz" -C /usr/local --strip-components=1
npx -y playwright@1.56.1 install-deps chromium

# Firefox and geckodriver, from Mozilla.
curl -fsSL 'https://download.mozilla.org/?product=firefox-latest-ssl&os=linux64-aarch64&lang=en-US' -o /tmp/firefox.tar.xz
tar -xJf /tmp/firefox.tar.xz -C /opt
gv=$(curl -fsSL -o /dev/null -w '%{url_effective}' https://github.com/mozilla/geckodriver/releases/latest | sed 's#.*/tag/##')
curl -fsSL "https://github.com/mozilla/geckodriver/releases/download/$gv/geckodriver-$gv-linux-aarch64.tar.gz" | tar -xz -C /usr/local/bin

# As the runner's user: Chromium. The path it prints is CI_CHROME_PATH.
npx -y playwright@1.56.1 install chromium
ls -d ~/.cache/ms-playwright/chromium-*/chrome-linux*/chrome
```

## What changes when the runner is yours

- **The deploy key.** With `DEPLOY_RUNNER` set, the job writes
  `LIGHTSAIL_DEPLOY_KEY` to the runner's temporary directory for the length of
  the job. The key can still run only the server's deploy command, but the
  machine that holds it is now yours to keep safe. Leave `DEPLOY_RUNNER` unset
  to keep the deploy on a hosted runner while only CI moves.
- **State.** A hosted runner is new for every job; a self-hosted one keeps its
  files, browser profiles and caches between jobs unless it is registered as
  ephemeral.
- **Who can run code on it.** Both `CI` jobs skip a pull request that comes
  from another repository, so only pushes and this repository's own branches
  reach the runner.
- **Availability.** A job waits in the queue while the runner is offline.
- **The browser.** The hosted run uses Google Chrome on x86-64; an ARM64 runner
  uses Chromium. A pass on one is not a pass on the other.
