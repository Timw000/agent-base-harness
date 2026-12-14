# Var verktygen hittar skills och subagenter

Uppgifterna gäller december 2026. Verktygen ändras ofta. Kontrollera mot aktuell dokumentation om något inte beter sig som beskrivet.

## Översikt

| | Claude Code | Codex | Cursor |
|---|---|---|---|
| Skills i projektet | `.claude/skills/<namn>/SKILL.md`. Följer symlänkar. Hittar även `.claude/skills` i undermappar när man arbetar med filer där. | `.agents/skills/<namn>/SKILL.md`, från arbetskatalogen upp till repots rot | `.agents/skills/`, `.cursor/skills/` och för kompatibilitet `.claude/skills/` och `.codex/skills/` |
| Skills för användaren | `~/.claude/skills/` | `~/.agents/skills/` | `~/.agents/skills/`, `~/.cursor/skills/`, `~/.claude/skills/`, `~/.codex/skills/` |
| Bara manuell start | `disable-model-invocation: true` i SKILL.md. Skillen startas bara med `/namn` och modellen ser inte beskrivningen. | `policy.allow_implicit_invocation: false` i `agents/openai.yaml`. Skillen startas bara med `$namn` eller `/skills`. | `disable-model-invocation: true` |
| Subagenter i projektet | `.claude/agents/<namn>.md`. Frontmatter med `name`, `description` och valfritt `tools`, `model`. Brödtexten är systemprompt. | `.codex/agents/<namn>.toml` med `name`, `description`, `developer_instructions`. Valfritt `model`, `model_reasoning_effort`, `sandbox_mode` med flera. | `.cursor/agents/`. Enligt tredjepartskällor även `.claude/agents/` och `.codex/agents/` (inte verifierat mot Cursors egen dokumentation) |
| Projektkonfiguration | `.claude/settings.json` | `.codex/config.toml`, läses från roten till arbetskatalogen och bara i betrodda projekt | `.cursor/` |

## Varför strategin ser ut som den gör

- **`.agents/skills` är originalet** eftersom Codex läser därifrån utan länkar och mappnamnet är neutralt. Claude Code läser inte `.agents/`, så den behöver symlänkar.
- **Symlänkar i stället för kopior.** Kopior glider isär. En symlänk ger en enda fil att ändra och granska.
- **Codex-agenter genereras.** Codex vill ha TOML och Claude Code markdown, så en symlänk räcker inte. Markdown är originalet eftersom det är lättare att skriva och granska. TOML-filen genereras och checkas in så att Codex fungerar utan byggsteg.
- **Inget i `.cursor/skills` eller `.cursor/agents`.** Cursor läser redan `.agents/skills` och `.claude/`. En tredje plats ger bara fler kopior.
- **Inget i undermappar.** Claude Code kan läsa nästlade `.claude/skills`, men då finns skills på flera ställen. Codex hittar dem bara om man startar i den undermappen. En plats i roten gör att alla verktyg och alla utvecklare ser samma sak. Det som avsiktligt ska ligga kvar, till exempel resurser för en container, listas i `.agents/sync-skills-ignore`.
- **`name` = filnamn för subagenter.** Codex och Claude Code identifierar agenten på namnet. Om namn och filnamn skiljer sig åt blir det olika agenter i olika verktyg.

## Kända begränsningar

- **Dubbletter i Cursor.** Cursor läser både `.agents/skills` och `.claude/skills`, och kan därför visa varje skill två gånger. Det finns ingen inställning för att stänga av kompatibilitetsläsningen, så det är en kostnad vi tar för en enda källa. Samma sak kan gälla subagenter om Cursor läser både `.claude/agents` och `.codex/agents`.
- **Manuella skills är osynliga för modellen.** I Claude Code kan en annan skill inte starta en manuell skill med namn. Hänvisa i stället med sökväg: "läs och följ `.agents/skills/<namn>/SKILL.md`".
- **Windows.** Symlänkar kräver Developer Mode eller administratörsrättigheter och `git config core.symlinks true` före checkout. Annars blir varje länk en textfil med sökvägen. Synkskriptet upptäcker det och säger till.
- **Codex-konfiguration.** `.codex/config.toml` gäller bara i projektets rot eller i en katalog mellan roten och arbetskatalogen. En `config.toml` inne i `.agents/skills/` läses aldrig. Hemligheter och personliga MCP-servrar hör hemma i `~/.codex/config.toml`.
- **Bindestreck i Codex-agentnamn.** Det är inte verifierat att Codex accepterar bindestreck i agentnamn i alla versioner. Prova en agent i Codex innan många döps om.

## Källor

- Claude Code: https://code.claude.com/docs/en/skills och https://code.claude.com/docs/en/sub-agents
- Codex: https://developers.openai.com/codex/skills, https://developers.openai.com/codex/subagents och https://developers.openai.com/codex/config-basic
- Cursor: https://cursor.com/docs/skills
