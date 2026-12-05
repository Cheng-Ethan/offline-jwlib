# Development rules (human-readable)

[简体中文](../../dev/DEVELOPMENT_RULES.md) · [Canonical source: AGENTS.md](../../../AGENTS.md)

This is a quick reference for people. **Agents and automation must use [`AGENTS.md`](../../../AGENTS.md) at the repo root**; if anything differs, AGENTS.md wins.

## Current baseline

- Version: **3.6.0** (initial baseline 0.13.0)
- Development branch: `develop`
- Release branch: `master` (published periodically by the user; agents do not push it)
- `main`: upstream import reference, not used for new work

## Version quick rules

| Change | Version | How to judge |
|---|---|---|
| Breaking change (backup format, module API, data structure) | `x.0.0` | Old data/backups/plugins stop working |
| Capability or architecture change with weight | `0.x.0` | Users notice a new capability, or interaction/storage/cache/import flow changes |
| Non-breaking maintenance | `0.x.y` | Docs, build, internal refactor, small visual consistency |
| Pure bug fix | **no bump** | Behaviour returns to what it should be |

Bump once per group of changes. Judge by user visibility, daily workflow and data/compatibility impact.

Version notes only carry what users need before upgrading: new capabilities, interaction changes, security/privacy, compatibility or migration, noticeable performance changes. Group them by theme and avoid file names, function names, module splits and other implementation detail; refactors and pure fixes belong in commit messages.

When bumping, sync: `project.json` → version constant in `src/modules/00-core-db.js` → `CHANGELOG.md` → `README.md` / `README.en.md`. HTML meta is injected by the build.

## Documentation ownership

- Users: `docs/user/` (install, usage, mobile, FAQ)
- Developers: `docs/dev/` (build, architecture, plugins, backup, testing, release, plan, rules)
- English: `docs/en/user/`, `docs/en/dev/`

Keep user docs free of developer jargon. Every doc change must update both languages and the README tables. Every new or changed user-visible behaviour must also update `CHANGELOG.md`, the relevant user/dev docs and their English mirrors; code-only changes are not enough.

## Language pack = plugin v0

A user language JSON is a **data-only extension (plugin v0)**: it replaces UI strings only. It cannot run code or access book data. A full code-plugin system does not exist yet.

## Commits

- Commit to `develop`; do not push `master` directly;
- `type: short description`, one thing per commit;
- never commit personal JWPUB samples, backups or secrets;
- security issues go through `SECURITY.md`.
