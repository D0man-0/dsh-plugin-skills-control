# Skill control

Skill control organizes the `/` skill picker without editing your skill files.

## What it adds

### Packs

A pack is a named folder of skills. In the `/` menu a pack appears as a single folder row with a skill count. Choosing the row (or pressing Tab / the chevron) rewrites the draft token to `/pack-id/`, and the menu then lists that pack's skills. The breadcrumb above the list (or Backspace) returns to the full list. Typing a query searches all non-hidden skills directly, including skills inside packs, so you do not need to open a pack to find something by name.

### Pinning

Pinned packs are shown first as "Pinned packs", followed by pinned skills as "Pinned skills". Unpinned packs, then loose skills, follow. The Hidden pack is always last. Hidden takes precedence over pinned: hiding a pinned skill keeps its pin preference but moves it into the Hidden pack.

### Hiding from the agent

Hiding a skill removes it from the model-facing skill catalog and makes the `skill` tool refuse it, while the skill stays user-invocable: it remains in the `/` picker under Hidden and still works when you type `/name` yourself. The change applies from the next agent step; earlier conversation turns that already loaded the skill are not rewritten. No `SKILL.md` or frontmatter is modified.

### Manager

Click **Skills** in the composer tool row or run `/skills`. The dialog lets you create, rename, pin, and delete packs; assign each available skill to a pack; pin/unpin skills; and hide/show skills from the agent. The skill list is loaded from the current session's skill catalog, so project/preset-specific skills appear there too.

## Storage

Organization state is stored at `$DSH_HOME/skills-control/state.json` (falling back to `~/.dsh`). The Host validates mutations and writes the file atomically. The file survives restarts and is shared by all sessions.

## Known constraints

- The stock `/` menu supports section headings, drillable folder rows, and breadcrumbs, but not inline expansion or per-row action buttons. Packs therefore expand as a submenu, and pin/hide actions live in the manager dialog.
- The integration reaches the shipped `/` skill source and the skill registry's read methods through non-public service internals. If those internals change in a DSH update, the plugin logs a console warning and falls back to the stock picker; the manager still opens, and state remains intact.
- Hiding doesn't grant extra permission: a skill already marked `disable-model-invocation` in its file stays hidden from the agent even after "Show" in the manager until its file policy is changed.
- Packs and pinned lists are keyed by skill name and apply wherever that skill is available. Names absent from the current session are kept in the state but only listed as unavailable in their pack.
