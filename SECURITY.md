# Security policy

## Reporting a vulnerability

Please report security problems privately, not in a public issue or pull
request. Use GitHub's private vulnerability reporting for this repository:
open the **Security** tab of
[HenryCooper86/Schematica](https://github.com/HenryCooper86/Schematica/security/advisories)
and choose **Report a vulnerability**. The report opens a draft security
advisory that only you and the maintainer can read.

Include what you found, how to reproduce it (a board file, a request, or the
steps in the editor), which edition it affects (the Node server, the static
edition on GitHub Pages, or the Cloudflare relay) and, if you have one, a
suggested fix. You will get an acknowledgement, and the advisory is where the
fix is discussed and credited.

## What is in scope

- The browser application: everything under `src/`, `css/`, `index.html` and
  `guide.html`, including board files, share links, autosave and project
  storage, imports (KiCad netlists, incident logs, write-ups, local documents)
  and exports.
- The Node server in `server/`: provider forwarding, the same-origin API,
  CVE record lookup, team-review storage and the deployment described in
  `docs/lightsail-deployment.md`.
- The Cloudflare Worker in `relay/` that fronts providers which do not answer
  browser requests.
- The vendored document readers under `vendor/` as they are used here.

## What is out of scope

- Vulnerabilities in third-party model providers (Anthropic, OpenAI-compatible
  services, OpenRouter, Z.AI, BigModel, Moonshot, DeepSeek, MiniMax, Alibaba
  Cloud, Google, Groq, Mistral and so on), in CVE.org or NVD, or in GitHub
  Pages and Cloudflare themselves. Report those to the provider.
- Problems that require a user to paste their own API key into a site they do
  not trust; the key is sent only to the endpoint the user configures.
- Example boards and teaching material: the CVE explainers and incident
  replays illustrate published records and fictional logs, nothing is run.

## Supported versions

Only the `main` branch is maintained. The deployed site follows `main`, so a
fix lands there and in the next deployment at the same time.
