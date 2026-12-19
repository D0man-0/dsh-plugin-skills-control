<p align="center">
  <img src="icon.svg" alt="Skill control icon" width="88" height="88">
</p>

<h1 align="center">Skill control for DeepSeek Harness</h1>

<p align="center">
  Collapsible skill packs, pinning, and agent visibility controls for the <code>/</code> skill picker in DeepSeek Harness.
</p>

<p align="center">
  <strong>English</strong> | <a href="README.ru.md">Русский</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue?style=flat-square" alt="License: MIT"></a>
  <a href="https://github.com/D0man-0/dsh-plugin-skills-control/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/D0man-0/dsh-plugin-skills-control/ci.yml?style=flat-square&label=CI" alt="CI status"></a>
  <img src="https://img.shields.io/badge/node-%E2%89%A520-339933?style=flat-square&logo=node.js&logoColor=white" alt="Node.js 20 or newer">
  <img src="https://img.shields.io/badge/DeepSeek%20Harness-plugin-4c8bf5?style=flat-square" alt="DeepSeek Harness plugin">
</p>

<p align="center">
  <a href="#features">Features</a> • <a href="#installation">Installation</a> • <a href="#usage">Usage</a> • <a href="#how-it-works">How it works</a> • <a href="#development">Development</a> • <a href="#limitations">Limitations</a>
</p>

Skill control adds organization to the skill picker that opens when you type `/` in a DeepSeek Harness chat. Group skills into compact folder-like packs, pin the ones you use most, and keep selected skills out of the agent's catalog and `skill` tool while leaving them available to you.

It is a self-contained DeepSeek Harness bundle: a Host plugin stores the organization state and enforces agent visibility, and a Web client plugin decorates the stock `/` picker and adds a manager dialog. Skill files and `SKILL.md` frontmatter are never modified.

## Features

- **Collapsible skill packs** — Group skills into named packs that appear as single folder rows in the `/` menu. Open a pack to see its skills; return with the breadcrumb or Backspace.
- **Pinning** — Pin whole packs or individual skills. Pinned packs are listed first, followed by pinned skills, then the remaining packs, loose skills, and finally the Hidden pack.
- **Agent visibility** — Hide a skill from the agent: it disappears from the model-facing skill catalog and the `skill` tool from the next step, but stays usable by you through the `/` picker or a typed `/skill-name`.
- **Manager dialog** — Open it from the **Skills** button in the composer tool row or with `/skills`. Create, rename, pin, and delete packs; assign skills to packs; pin skills; hide or show skills from the agent.
- **Search everywhere** — Typing a query in `/` searches every non-hidden skill directly, including skills inside packs. Matching hidden skills stay under the Hidden section.
- **Local and durable** — State lives in a JSON file under your DSH home and is shared by every session. The plugin makes no external network calls and collects no telemetry.
- **English and Russian UI** — Picker section headings and the manager dialog are localized in both languages.

## Installation

Skill control is installed as a local DeepSeek Harness bundle.

> [!NOTE]
> Requires DeepSeek Harness 0.2.x. The plugin was developed against version 0.2.2-rc.5 of the Web/Desktop client.

1. Clone this repository (or download its contents) to a local folder.
2. In DeepSeek Harness open **Plugins** and choose **Add plugin**, then select that folder.
3. Refresh the Web GUI if the **Skills** button is not visible right away.

If you are using the `plugin_manager` tool, install the absolute folder path with `install_bundle`. No build step or npm dependencies are required: the bundle is plain ESM JavaScript ([index.js](index.js) and [client.js](client.js)).

## Usage

### Organize skills

Open the manager from the **Skills** button in the composer tool row or by typing `/skills` in a chat.

- Create a pack by entering a name and pressing **Create**.
- Assign a skill to a pack with the pack selector on its row. A skill belongs to at most one pack.
- Pin or unpin a pack or skill with the star button.
- **Hide** removes a skill from the agent's catalog; **Show** makes it visible to the agent again.
- **Rename** updates a pack name inline; **Delete** removes only the pack, never the skills in it.
- Use the filter field to find skills by name or description.

### Use the `/` picker

Type `/` in the composer and browse the Skills section:

1. Pinned packs
2. Pinned skills
3. Remaining packs
4. Loose skills (skills not in a pack)
5. Hidden pack

Choose a pack row (click, Enter, or Tab/chevron) to open it. The draft token changes to `/<pack-id>/`, the menu lists that pack's skills, and breadcrumbs appear above the list. Click the root breadcrumb or press Backspace to return to the full list.

Type a query to search all non-hidden skills directly, including skills inside packs. Selecting a skill inserts `/skill-name ` into the composer, exactly like the stock picker.

> [!NOTE]
> Hidden skills are hidden from the agent, not from you. They remain in the `/` picker under **Hidden**, keep their saved pin preference, and still work when invoked explicitly with `/skill-name`. Hiding is applied on future agent steps; instructions already loaded in earlier conversation turns are not rewritten.

Pinning still matters for hidden skills only as a saved preference: the Hidden pack always stays at the bottom.

## How it works

| Part | File | Responsibility |
| --- | --- | --- |
| Host plugin | [index.js](index.js) | Loads and persists state, serves the local HTTP API, and overlays skill-registry reads to hide skills from the agent. |
| Web client plugin | [client.js](client.js) | Decorates the `/` skill source with packs, sections, and breadcrumbs; registers the manager dialog, composer button, and `/skills` command. |
| Bundle patch | [cordis.patch.yml](cordis.patch.yml) | Inserts the `skills-control` Host row into the profile. |
| Plugin detail page | [docs/DETAIL.md](docs/DETAIL.md) | User-facing description shown by the Plugin Manager. |

### State and storage

Organization state is stored at `$DSH_HOME/skills-control/state.json` (falling back to `~/.dsh/skills-control/state.json`). You can override the path with the optional `stateFile` row config. The Host validates mutations, normalizes pack ids, and writes the file atomically using a temporary file and rename.

```json
{
  "version": 1,
  "packs": [
    {
      "id": "office",
      "name": "Office",
      "skills": ["office-docx", "office-xlsx"],
      "pinned": true
    }
  ],
  "pinnedSkills": ["codeql-analyze"],
  "hiddenSkills": ["app-store-audit"]
}
```

### Local HTTP API

The Web client communicates with the Host through two session-local routes registered on the DSH connection:

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/skills-control/state` | Return the current state. |
| `POST` | `/api/skills-control/mutate` | Apply one operation and return the updated state. |

Supported operations are `createPack`, `renamePack`, `deletePack`, `assignSkill`, `pinPack`, `pinSkill`, and `hideSkill`. Invalid skill names, pack ids, or operations return HTTP 400 with an `error` message.

### Agent visibility

The Host wraps the `snapshot`, `list`, and `get` reads on the skill registry. For names in `hiddenSkills`, returned summaries and definitions keep `userInvocable: true` but report `modelInvocable: false`. As a result:

- the model-facing skill catalog and the `skill` tool exclude hidden skills;
- the user-facing `skills/list` RPC still lists them, marked as not model-invocable;
- typed `/skill-name` invocation still injects the instructions for that turn;
- the next agent step receives a replacement catalog without hidden skills.

The wrapper restores the original methods when the plugin is disposed or reloaded.

## Development

Development requires Node.js 20 or newer; there are no npm dependencies.

```bash
npm run check   # syntax-check index.js and client.js
npm test        # run the Host and client logic tests
```

The test suite in [test/run-tests.mjs](test/run-tests.mjs) creates a temporary DSH home and covers state mutations and validation, persistence, the hidden-skill registry overlay, method restoration on disposal, source decoration, pack drill-down, breadcrumbs, section ordering, and late source registration. CI runs both commands on push and pull requests via [.github/workflows/ci.yml](.github/workflows/ci.yml).

```text
index.js              Host plugin: state, HTTP routes, registry overlay
client.js             Web client plugin: picker decoration, manager UI, /skills
cordis.patch.yml      Bundle patch inserting the Host row
locale/               Plugin Manager metadata (English, Russian)
docs/DETAIL.md        Plugin detail page
test/run-tests.mjs    Dependency-free Node.js test suite
icon.svg              Plugin icon
```

## Limitations

> [!WARNING]
> The picker integration decorates the shipped `skill` trigger source and wraps the skill registry's read methods through non-public service internals. A future DeepSeek Harness release can change those shapes. If that happens, the plugin logs a console warning and leaves the stock picker working; the manager dialog and saved state remain available.

- **Drill-down, not inline expansion** — The stock `/` menu supports section headings, drillable folder rows, and breadcrumbs, but not inline expansion or per-row action buttons. Packs therefore open as a submenu, and pin/hide actions live in the manager dialog.
- **Hiding affects future steps** — Already loaded skill instructions stay in earlier conversation history; hiding prevents new catalog entries and later `skill` tool loads.
- **Skill file policy wins** — A skill marked `disable-model-invocation: true` in its own file stays hidden from the agent even if you choose **Show** in the manager, because the plugin only restricts visibility and never grants it.
- **Names are shared across sessions** — Packs and pinned lists are keyed by skill name and apply wherever that skill is available (including other workspaces or presets). Names absent from the current session remain in state but are shown as unavailable in their pack.
- **Stock picker fallback** — If the expected input-trigger or skill-registry shape is unavailable, the plugin disables the affected integration with a warning instead of breaking the picker.
