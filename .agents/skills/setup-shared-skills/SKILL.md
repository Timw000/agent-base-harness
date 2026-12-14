---
name: setup-shared-skills
description: Sätter upp ett git-projekt så att Codex, Claude Code och Cursor delar samma skills och subagenter. Originalen ligger i .agents/, Claude Code får symlänkar i .claude/ och Codex får genererade agentfiler i .codex/agents/. Installerar synkskript, git-hooks och en CI-kontroll för GitHub eller GitLab och flyttar befintliga skills dit de ska. Använd endast när användaren uttryckligen ber om det, till exempel "sätt upp delade skills", "synka skills mellan Codex och Claude Code" eller när skillen nämns vid namn.
disable-model-invocation: true
---

# Sätt upp delade skills och subagenter

Svara på användarens språk. `<skill>` nedan är mappen som innehåller den här filen.

## Mål

När du är klar ska projektet klara sig utan den här skillen:

| Sökväg | Innehåll |
|---|---|
| `.agents/skills/<namn>/` | Original för varje skill, hela mappen med skript, referenser och mallar. Codex läser härifrån direkt. |
| `.agents/agents/<namn>.md` | Original för varje subagent: frontmatter med `name` och `description` och instruktionerna i brödtexten. |
| `.claude/skills/<namn>` | Relativ symlänk till `../../.agents/skills/<namn>`. |
| `.claude/agents/<namn>.md` | Relativ symlänk till `../../.agents/agents/<namn>.md`. |
| `.codex/agents/<namn>.toml` | Genereras från originalet och har en rubrikrad som säger att filen är genererad. |
| `scripts/sync-skills.mjs` | Synkskriptet. Det är fristående och beror inte på den här skillen. |
| `.githooks/pre-commit`, `.githooks/pre-push` | pre-commit synkar och stagear, pre-push kontrollerar. Båda körs bara när skills eller subagenter berörs. |
| CI-jobb | Kör `--check`. GitHub Actions eller GitLab CI. |
| README-avsnitt | Beskriver arbetssättet för teamet. |

Reglerna som synkskriptet upprätthåller finns i kommentaren överst i `<skill>/assets/sync-skills.mjs`. De viktigaste:

- **Bara originalen ändras för hand.** Allt i `.claude/skills`, `.claude/agents` och `.codex/agents` härleds.
- **En mapp eller fil som lagts direkt i `.claude/` flyttas till `.agents/`.**
- **Vid krock vinner `.agents/`.** Kopian sparas i `.tmp/skills-backup/`.
- **En skill som bara får startas manuellt** har `disable-model-invocation: true` i SKILL.md och `policy.allow_implicit_invocation: false` i `agents/openai.yaml`.
- **Skills och subagenter i undermappar, `.cursor/skills` eller `.cursor/agents` stoppas.** Undantag: sökvägar som står i `.agents/sync-skills-ignore`.

## Regler för dig

- **Inget pushas och inget committas** om inte användaren uttryckligen ber om det. Föreslå en egen gren innan du ändrar något.
- **Flytta med `git mv`** så att historiken följer med. Radera aldrig en skill eller subagent som inte är en bekräftad dubblett.
- **Skriv aldrig över befintliga hooks, CI-filer eller ett befintligt synkskript.** Läs dem först och slå ihop för hand. `install.mjs` vägrar skriva över utan `--force`.
- **Följ projektets instruktionsfiler** (AGENTS.md, CLAUDE.md). De går före den här skillen.

## Arbetsgång

### 1. Förutsättningar

Kontrollera att projektet är ett git-repo, att Node 18 eller senare finns och vilken gren som är utcheckad. Finns det ocommittade ändringar, fråga om de ska committas eller läggas undan först. Annars blandas de ihop med migreringen.

### 2. Inventera

```sh
node <skill>/scripts/inventory.mjs --target <repo>        # läsbar rapport
node <skill>/scripts/inventory.mjs --target <repo> --json # för egen analys
```

Rapporten visar:

- CI-värd;
- hook-hanterare;
- varje mapp med skills eller subagenter, även i undermappar och `.cursor/`;
- vilka som är symlänkar;
- aktiveringspolicy;
- dubbletter, och om de är identiska;
- SKILL.md-filer utanför kända platser;
- filer som refererar till sökvägar som ska flyttas.

Läs innehållet i de skills och subagenter som har dubbletter eller saknar frontmatter.

### 3. Stäm av beslut med användaren

Sammanfatta inventeringen kort och fråga bara om det du inte kan avgöra själv. Ställ alla frågor på en gång:

1. **Dubbletter som skiljer sig åt.** Vilken version ska bli original, eller ska de slås ihop? Visa skillnaden.
2. **Vilka skills ska bara få startas manuellt?** Föreslå utifrån beskrivningar och befintliga flaggor. Typiskt manuella: setup-, release-, deploy- och granskningsflöden och skills med sidoeffekter.
3. **CI-värd**, om inventeringen inte visar entydigt GitHub eller GitLab. För GitLab: vilket stage jobbet ska ligga i.
4. **Hooks**, om projektet redan har husky, lefthook, pre-commit eller ett eget `core.hooksPath`. Ska synken in där i stället för i `.githooks/`?
5. **Mappar i undermappar som avsiktligt ska ligga kvar**, till exempel resurser som byggs in i en container. De listas i `.agents/sync-skills-ignore`.

### 4. Migrera

Följ [references/migration.md](references/migration.md). Kort:

- **Skills.** Flytta hela mappen till `.agents/skills/<namn>/` med `git mv`. Mappnamnet ska vara samma som `name` i frontmattern.
- **Subagenter.** Flytta till `.agents/agents/<namn>.md`. `name` måste vara samma som filnamnet.
- **Andra format.** Codex-TOML utan original, `.cursor/agents` och liknande konverteras till markdown-original.
- **Gamla mappar.** Ta bort dem när de är tomma.
- **Aktiveringspolicy.** Sätt `disable-model-invocation: true` på manuella skills. `agents/openai.yaml` skapas av synken.

### 5. Installera

```sh
node <skill>/scripts/install.mjs --target <repo> --ci <github|gitlab> [--gitlab-stage <stage>] --enable-hooks --dry-run
node <skill>/scripts/install.mjs --target <repo> --ci <github|gitlab> [--gitlab-stage <stage>] --enable-hooks
```

Kör först med `--dry-run` och läs rapporten. Skriptet:

- kopierar synkskriptet;
- skriver hooks (utom när en hook-hanterare finns), med Git LFS-anrop om repot använder LFS;
- skriver CI-filen;
- lägger `/.tmp/skills-backup/` i `.gitignore`;
- med `--enable-hooks`: sätter `core.hooksPath`.

Det varnar för ignore-regler som skulle dölja filer som måste committas. Följ "Next steps" i utskriften. För GitLab behöver CI-filen inkluderas från `.gitlab-ci.yml`. Med en hook-hanterare lägger du in anropen enligt [references/hooks-and-ci.md](references/hooks-and-ci.md).

Avgör hur hooks aktiveras i nya kloner och dokumentera det. Har projektet en `package.json` i roten är ett `prepare`-skript vanligast, se hooks-referensen. Fråga innan du ändrar `package.json`.

### 6. Synka och rätta referenser

```sh
node scripts/sync-skills.mjs
node scripts/sync-skills.mjs --check
```

Sök sedan efter gamla sökvägar och rätta dem: inventeringens referenslista och en egen sökning på varje gammal sökväg. Det gäller:

- länkar och sökvägar i skills, subagenter och skript;
- README-filer, AGENTS.md, CLAUDE.md;
- editorinställningar och CI.

Relativa länkar inne i en flyttad skill brukar fungera oförändrade. Länkar till andra skills gör det inte.

**Manuella skills syns inte för modellen.** När en skill hänvisar till en manuell skill, skriv "läs och följ `.agents/skills/<namn>/SKILL.md`" i stället för att nämna skillen vid namn. Instruktionsfiler som AGENTS.md ska inte lista skills, eftersom verktygen redan visar beskrivningarna för modellen.

### 7. Dokumentera

Lägg in ett README-avsnitt utifrån [assets/readme-section.md](assets/readme-section.md) på projektets dokumentationsspråk. Anpassa skriptsökväg, hur hooks aktiveras och CI-jobbets namn.

### 8. Verifiera

1. Kör `node <skill>/scripts/selftest.mjs`. Det installerar uppsättningen i ett tillfälligt repo och kör alla scenarier med riktiga commits och pushar. Alla tester ska passera.
2. Kör `node scripts/sync-skills.mjs --check` i projektet. Det ska ge exit 0.
3. Kontrollera med `git status` och `git diff --stat` att bara avsedda filer har ändrats. Kontrollera också att symlänkarna stagas som symlänkar: `git ls-files -s .claude` ska visa läge `120000`.
4. Om användaren har verktygen tillgängliga, be dem bekräfta att Claude Code (`/agents` och skill-listan) och Codex (`/skills`) hittar allt.

### 9. Avsluta

- **Ta bort setup-skillen ur projektet** om den kopierats in i det (`.agents/skills/setup-shared-skills` eller en länk i `.claude/skills`) och kör synken igen. Projektet ska inte referera till den.
- **Sammanfatta för användaren:**
  - vad som flyttats och vad som slagits ihop;
  - vilka skills som är manuella;
  - var säkerhetskopior hamnat;
  - vad varje utvecklare måste göra en gång (aktivera hooks, Node);
  - öppna frågor.
- **Commit och push** görs bara på uttrycklig begäran.

## Referenser

- [references/tool-discovery.md](references/tool-discovery.md) – var Claude Code, Codex och Cursor letar efter skills och subagenter, aktiveringsflaggor, Codex-agentformatet och kända begränsningar. Läs den när du är osäker på varför en fil ska ligga någonstans.
- [references/migration.md](references/migration.md) – detaljregler för flytt, dubbletter, namn, konvertering av subagenter och referenser.
- [references/hooks-and-ci.md](references/hooks-and-ci.md) – hook-strategin, integration med husky, lefthook och pre-commit, aktivering i nya kloner och detaljer för GitHub och GitLab.
