# Agent Base Skills

Föredragen bas-setup för AI-kodagenter: skills, hooks, `AGENTS.md`, MCP och relaterad konfiguration.
### Skills och subagenter för AI-agenter

Codex, Claude Code och Cursor delar samma skills och subagenter. Redigera bara originalen:

- **Skills:** `.agents/skills/<namn>/SKILL.md`, med skript, referenser och mallar i samma mapp.
- **Subagenter:** `.agents/agents/<namn>.md`, med `name` (samma som filnamnet) och `description` i frontmattern.

Resten härleds av `node scripts/sync-skills.mjs` och committas:

- `.claude/skills/<namn>` och `.claude/agents/<namn>.md` är symlänkar till originalen.
- `.codex/agents/<namn>.toml` genereras från subagenten. Redigera aldrig för hand.
- `agents/openai.yaml` med `policy.allow_implicit_invocation: false` skapas för skills med `disable-model-invocation: true`.

**Gör:** skapa nya skills och subagenter i `.agents/`, håll dem i rotmappen, och hänvisa till manuella skills via sökväg.
**Gör inte:** redigera via `.claude/` eller committa med `--no-verify`.

**Automation:**

- Aktivera hooks en gång per klon: `git config core.hooksPath .githooks` (Node krävs).
- pre-commit synkar och stagear, pre-push kontrollerar.
- CI (`agent-skills-sync`) kör `node scripts/sync-skills.mjs --check`.
