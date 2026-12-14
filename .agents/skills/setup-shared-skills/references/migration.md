# Migrera befintliga skills och subagenter

Utgå från inventeringen (`scripts/inventory.mjs`). Gör migreringen innan du kör synken. Synken flyttar bara det som ligger i `.claude/skills` och `.claude/agents` i roten. Allt annat stoppas med fel tills det är flyttat.

## Skills

1. **Flytta hela mappen** med `git mv <gammal>/<namn> .agents/skills/<namn>`. Skript, `references/`, `templates/`, `assets/` och `agents/openai.yaml` följer med.
2. **Mappnamn = `name`.** Mappnamnet ska vara samma som `name` i frontmattern. Byt namn på mappen, inte på `name`, om det namnet redan används av användare eller andra skills.
3. **Symlänkar i `.agents/skills`.** En symlänk dit, till exempel `.agents/skills/x -> ../../client/.claude/skills/x`, ska ersättas: ta bort länken och flytta originalet dit.
4. **En symlänk för hela `.claude/skills`** (`.claude/skills -> ../.agents/skills`) ersätts av synken med en länk per skill. Gör du det för hand: `git rm .claude/skills` och kör synken.
5. **Omvänd uppsättning** (`.agents/skills -> ../.claude/skills`, där originalen ligger i `.claude`): ta bort länken, kör `git mv .claude/skills .agents/skills` och kör synken.
6. **Dubbletter:**
   - Identiska: behåll en, ta bort övriga med `git rm -r`.
   - Olika: visa `diff -ru` för användaren och låt hen välja eller slå ihop. Gissa aldrig. Spara gärna den förlorande versionen i `.tmp/skills-backup/manual/` innan du tar bort den.
7. **Mappar som avsiktligt ska ligga kvar**, till exempel skills som kopieras in i en container-image, läggs i `.agents/sync-skills-ignore` med en kommentar om varför. En sökvägsprefix per rad.
8. **Tomma rester.** Ta bort tomma mappar och gamla editorspecifika mappar som blivit tomma (`client/.claude`, `docs/.cursor` och liknande). Kontrollera först att de inte innehåller något annat, till exempel `settings.json`, `rules/` eller `mcp.json`. Sådant ska inte flyttas av den här skillen.

## Subagenter

1. **Original** i `.agents/agents/<namn>.md`:
   ```markdown
   ---
   name: <namn>
   description: <när agenten ska användas>
   ---

   <instruktioner>
   ```
   Andra Claude Code-fält (`tools`, `model`, `color` …) får finnas kvar. De följer med symlänken men kommer inte med i Codex-TOML-filen.
2. **`name` = filnamn utan `.md`.** Byt namn och rätta alla referenser i andra agenter, skills och dokumentation. Passa på att rätta stavfel i namn.
3. **Bara Codex-TOML utan original:** skapa markdown-originalet. `name` och `description` blir frontmatter och `developer_instructions` blir brödtext. Ta sedan bort den handskrivna TOML-filen. Synken genererar en ny. Har TOML-filen fält som `model` eller `sandbox_mode` som ska behållas, tala om det för användaren. Generatorn skriver bara de tre obligatoriska fälten.
4. **`.cursor/agents/*.md`:** flytta till `.agents/agents/` med `git mv`.
5. **Inga undermappar** i `.agents/agents/`. Lägg alla filer platt.
6. **Orkestratorer** som anropar andra subagenter ska hänvisa till namnet. Behövs en sökväg, använd `.agents/agents/<namn>.md`.

## Aktiveringspolicy

- **Manuell:** sätt `disable-model-invocation: true` i SKILL.md. Synken skapar `agents/openai.yaml` med `policy.allow_implicit_invocation: false` om filen saknas. Finns filen redan med annat innehåll måste du lägga till `policy`-blocket själv.
- **Automatisk:** varken flaggan eller policyblocket får finnas. Synken stoppar om de två inte stämmer överens.
- **Skills som hänvisar till manuella skills** ska använda sökväg: "läs och följ `.agents/skills/<namn>/SKILL.md`".

## Referenser att rätta

Sök efter varje gammal sökväg, till exempel med `git grep -n -F '<gammal sökväg>/'`, och efter skillnamn som bytts. Vanliga ställen:

- skills och subagenter som länkar till varandra (relativa länkar mellan skills ändras när de flyttas);
- skript som läser filer i en skill (`checks.json`, sökvägar i `.mjs`/`.py`);
- README, AGENTS.md, CLAUDE.md, wikisidor;
- CI-filer, Dockerfiles och editorinställningar (`.vscode`, `.cursor/mcp.json`);
- testpayloads och fixtures.

Relativa länkar inom en skill (`references/x.md`) fungerar oförändrade eftersom hela mappen flyttas.

## AGENTS.md och CLAUDE.md

- **Lista inte skills eller subagenter.** Verktygen visar beskrivningarna för modellen ändå, och listor blir inaktuella.
- **Hänvisa till manuella skills med sökväg** när instruktionsfilen ska styra när de används.
- **En gemensam instruktionsfil.** Har projektet både AGENTS.md och CLAUDE.md med samma innehåll, föreslå att CLAUDE.md blir en symlänk till AGENTS.md eller innehåller `@AGENTS.md`. Fråga först, eftersom det ligger utanför den här skillen.
