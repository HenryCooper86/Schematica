# Use Schematica from an AI agent

[Documentation home](README.md) · [Development](development.md)

`mcp/server.mjs` gives an AI agent, such as Claude Code, the tools the editor's
own assistant uses: it can draw a board, run the design rules, fix what they
report and save a `.schematica.json` file in your project. It speaks the
[Model Context Protocol](https://modelcontextprotocol.io) over standard input and
output. It needs Node.js 22 or newer.

## Set it up

In Claude Code, from the project that should hold the boards:

```sh
claude mcp add schematica -- npx --allow-git=root -y github:HenryCooper86/Schematica --root "$PWD"
```

npm 12 and later refuse packages from a git repository unless `--allow-git=root` is
given; older versions ignore it. The first start fetches the repository and can take a
minute, which is longer than some clients wait. If yours reports a timeout, connect again.

That fetches the server from this repository, so your Git must be able to read it. With
a copy of the repository on disk, start that instead; nothing is fetched or installed:

```sh
claude mcp add schematica -- node /path/to/Schematica/mcp/server.mjs --root "$PWD"
```

Other clients take either command in their configuration file:

```json
{
  "mcpServers": {
    "schematica": {
      "command": "node",
      "args": ["/path/to/Schematica/mcp/server.mjs", "--root", "/path/to/your/project"]
    }
  }
}
```

| Option | Meaning |
| --- | --- |
| `--root DIR` | The only folder boards are read from and written to. The default is the folder the client starts the server in. |
| `--site URL` | The editor that share links open. Point it at your own deployment if you run one. |

Then ask for what you want, for example: "Draw an ESP32-S3 with a BME280 on I2C
and an AMS1117-3.3 regulator from USB, check it, and save it as
`docs/sensor.schematica.json`." Or, for a design you already have: "Export the netlist of
`hardware/logger.kicad_sch` with kicad-cli, import it, and tell me what the checks find."

## What the agent can do

The server holds one board in memory at a time.

| Tools | Use |
| --- | --- |
| `new_board`, `open_board`, `save_board` | Start, load and write a board file |
| `import_kicad` | Start a board from a KiCad netlist in the folder, with a list of what was recognised so it can be corrected |
| `search_parts`, `list_presets`, `rdk_reference`, `read_skill` | Find parts and their ports |
| `apply_edits`, `arrange` | Add, connect, change, remove and lay out items |
| `fill_known_values` | Fill blank voltage limits and bus speeds from [datasheets and marked rails](engineering-workflows.md#interfaces) |
| `pin_map` | List or set the [pin of each signal](engineering-workflows.md#pin-map) and read the C header |
| `get_board`, `run_checks` | Read the board and its findings |
| `set_power_tags` | Draw power and ground as tags |
| `reconstruct_from_log`, `cve_explainer` | Build an incident or CVE board |
| `view_board` | See the board as a picture, with what the layout checks find. A Chrome, Chromium or Edge already on the machine draws it; set `CHROME_PATH` if it is not found |
| `export_svg`, `share_link` | Hand the result to a person |

## What it will not do

- Read or write outside `--root`, including through `..` or a symbolic link.
- Replace a file it did not open, or one that changed on disk since it was opened, or
  drop unsaved changes, unless the agent says so in the call (`overwrite`, `discard`).
- Use the network, with one exception: `cve_explainer` looks up the CVE id it is
  given in the public CVE record service.
- Upload a board. A share link carries the whole board after its `#`, so anyone you
  give the link to can read it.

The agent you connect does read the boards, and sends what it reads to its own model
provider. As in the editor, the checks compare declared values. They do not simulate
a circuit or certify hardware.

For a check in CI with no agent involved, use
[`npm run check:board`](development.md#check-a-saved-board-without-opening-the-editor).
