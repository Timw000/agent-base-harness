<!-- Template for the project README. Translate to the project's documentation language and adjust
     the script path, how hooks are enabled and the CI job name. Remove this comment. -->

### Skills and subagents for AI agents

Codex, Claude Code and Cursor share the same skills and subagents. Edit only the originals:

- **Skills:** `.agents/skills/<name>/SKILL.md`, with scripts, references and templates in the same folder.
- **Subagents:** `.agents/agents/<name>.md`, with `name` (same as the file name) and `description` in the frontmatter and the instructions in the body.

Everything else is derived by `node scripts/sync-skills.mjs` and committed:

- `.claude/skills/<name>` and `.claude/agents/<name>.md` are symlinks to the originals.
- `.codex/agents/<name>.toml` is generated from the subagent. Never edit it by hand.
- `agents/openai.yaml` with `policy.allow_implicit_invocation: false` is created for skills with `disable-model-invocation: true`. Those skills only run when someone asks for them explicitly.

**Do:**

- **Create a new skill or subagent in `.agents/`.** Something placed in `.claude/skills` or `.claude/agents` is moved there automatically at the next commit.
- **Keep skills and subagents in the root.** Folders in subprojects (`client/.claude/skills`) and `.cursor/skills`/`.cursor/agents` are rejected. Exceptions are listed in `.agents/sync-skills-ignore`.
- **Refer to manual skills by path** ("read and follow `.agents/skills/<name>/SKILL.md`"). The model cannot see them by name.

**Don't:**

- **Edit through `.claude/`** expecting it to stick if the original differs. On conflict `.agents/` wins and the other copy is saved in `.tmp/skills-backup/`.
- **Commit with `--no-verify`** to get past a sync error. CI will stop it anyway.

**Automation:**

- **Enable hooks once per clone** with `git config core.hooksPath .githooks`.
- **pre-commit** syncs and stages the result when a commit touches skills or subagents.
- **pre-push** only checks.
- **CI** (`agent-skills-sync`) runs `node scripts/sync-skills.mjs --check` and fails if anything is out of sync. Node is required locally for the hooks.
