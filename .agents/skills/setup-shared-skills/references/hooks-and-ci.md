# Hooks och CI

## Strategi

| Steg | Kommando | Gör |
|---|---|---|
| pre-commit | `node scripts/sync-skills.mjs --pre-commit` | Om något stagat rör skills eller subagenter: synkar och stagear resultatet, så att det hamnar i samma commit. Stoppar commiten vid fel. |
| pre-push | `node scripts/sync-skills.mjs --pre-push` | Om de commits som pushas rör skills, subagenter eller synkskriptet: kontrollerar utan att ändra. Stoppar pushen om något är osynkat. Läser refs från stdin. Saknas de kontrolleras alltid. |
| CI | `node scripts/sync-skills.mjs --check` | Samma kontroll för alla, även de som inte aktiverat hooks. Körs bara när relevanta sökvägar ändrats. |

Det är synkskriptet som avgör om något är relevant, så hooks blir enrads-anrop oavsett hook-hanterare. Saknas Node hoppar hooken över med en varning i stället för att stoppa. CI fångar det.

**Känt beteende:**

- **pre-push kontrollerar arbetskatalogen, inte de pushade commitsen.** Lokala osynkade ändringar kan stoppa en push som i sig är korrekt. Kör synken eller lägg undan ändringarna.
- **Ett fel mitt i synken backar inte det som redan ändrats.** Kör `git status`, rätta felet och synka igen.

## Utan hook-hanterare: `.githooks/`

`install.mjs` skriver `.githooks/pre-commit` och `.githooks/pre-push`. Varje klon aktiverar dem en gång:

```sh
git config core.hooksPath .githooks
```

Inställningen delas av alla worktrees i klonen. Hooks som ligger i `.git/hooks/` slutar köras när `core.hooksPath` är satt. `install.mjs` listar dem, så flytta in det som behövs i `.githooks/`.

**Git LFS.** LFS lägger sina hooks i `.git/hooks`, och de körs inte när `core.hooksPath` är satt. Utan dem laddas LFS-objekt inte upp vid push. Använder repot LFS (`filter=lfs` i `.gitattributes`) skriver `install.mjs` därför:

- `post-checkout`, `post-commit` och `post-merge` som anropar `git lfs <hook>`;
- `git lfs pre-push` i pre-push, före kontrollen av skills.

Har projektet redan egna `.githooks`, lägg in LFS-anropen själv.

Sätt för att aktivera automatiskt i nya kloner (välj ett, fråga användaren):

- **Node-projekt med `package.json` i roten:** `"prepare": "git config core.hooksPath .githooks || true"`. Körs vid `npm install`. Har projektet redan ett `prepare`-skript, lägg till med `&&`.
- **Befintligt setup-skript** (till exempel för worktrees eller onboarding): lägg till `git config core.hooksPath .githooks` där.
- **Annars:** dokumentera kommandot i README. CI fångar den som glömmer.

## Med hook-hanterare

Installera inte `.githooks/`. Lägg in anropen i hanteraren:

**husky** (`.husky/pre-commit` och `.husky/pre-push`), lägg till en rad i varje:

```sh
node scripts/sync-skills.mjs --pre-commit
```

```sh
node scripts/sync-skills.mjs --pre-push
```

**lefthook** (`lefthook.yml`):

```yaml
pre-commit:
  commands:
    sync-skills:
      run: node scripts/sync-skills.mjs --pre-commit
pre-push:
  commands:
    sync-skills:
      run: node scripts/sync-skills.mjs --pre-push
      use_stdin: true
```

**pre-commit** (`.pre-commit-config.yaml`). Ramverket skickar inte refs på stdin vid pre-push, så då kontrolleras alltid:

```yaml
- repo: local
  hooks:
    - id: sync-skills
      name: sync agent skills
      entry: node scripts/sync-skills.mjs --pre-commit
      language: system
      pass_filenames: false
      always_run: true
      stages: [pre-commit]
    - id: check-skills
      name: check agent skills
      entry: node scripts/sync-skills.mjs --check --quiet
      language: system
      pass_filenames: false
      always_run: true
      stages: [pre-push]
```

pre-commit-ramverket stashar ostagade ändringar och klagar om en hook ändrar filer. Därför kan första commiten efter en synk behöva göras om. Det är förväntat.

**simple-git-hooks** (`package.json`):

```json
"simple-git-hooks": {
  "pre-commit": "node scripts/sync-skills.mjs --pre-commit",
  "pre-push": "node scripts/sync-skills.mjs --pre-push"
}
```

Kör `npx simple-git-hooks` efter ändringen. Finns redan kommandon, kedja dem med `&&`.

## GitHub Actions

`install.mjs --ci github` skriver `.github/workflows/agent-skills-sync.yml`:

- **Körs** vid push och pull request när relevanta sökvägar ändrats.
- **Kräver** bara Node, och Ubuntu-runnern har git och symlänkstöd.
- **Kräver obligatorisk status för PR:** lägg jobbet `check` som required status check i branch protection eller rulesets. Annars är det bara informativt.
- **Uppdatera** `actions/checkout` och `actions/setup-node` till senaste major-version om mallen är äldre.

## GitLab CI

`install.mjs --ci gitlab --gitlab-stage <stage>` skriver `.gitlab/ci/agent-skills-sync.yml`. Det mesta är handpåläggning:

- **Inkludera filen** från `.gitlab-ci.yml`:
  ```yaml
  include:
    - local: '.gitlab/ci/agent-skills-sync.yml'
  ```
  Finns redan ett `include:`, lägg till raden där.
- **Stage.** Det angivna stage måste finnas i projektets `stages:`. Välj ett tidigt stage. Jobbet har `needs: []` och väntar inte på något.
- **Image.** Använd en image med både Node och git. `node:22` fungerar, men `-slim` och `-alpine` saknar git. Har projektet en egen variabel för Node-image, till exempel `$NODE_DOCKER_IMAGE`, använd den om den innehåller git.
- **Regler.** Ta efter projektets egna regler. Har andra jobb regler som utesluter vissa pipelines, till exempel schemalagda beroendeuppdateringar, gör samma sak här. Jobbet körs i MR-pipelines och grenpipelines när relevanta sökvägar ändrats. För nya grenar utan jämförelsebas räknar GitLab `changes` som sant.
- **Runners.** Tvingar projektet taggar på runners, lägg till samma `tags:`.
- **Self-hosted GitLab.** Remote-URL:en innehåller inte alltid "gitlab". Därför ser `install.mjs` först efter `.gitlab-ci.yml`.
- **Krav före merge.** Aktivera "Pipelines must succeed" för att jobbet ska stoppa merge.

## Felsökning

| Symptom | Orsak och åtgärd |
|---|---|
| Hooken körs inte | Kontrollera `git config core.hooksPath` och att filerna är körbara (`chmod +x .githooks/*`, `git update-index --chmod=+x`). |
| `.claude/skills/x` är en textfil | Symlänkar checkades ut som filer, oftast på Windows. Kör `git config core.symlinks true`, aktivera Developer Mode och checka ut igen. |
| CI säger "out of sync" men lokalt är allt rätt | Hooks är inte aktiverade lokalt eller commiten gjordes med `--no-verify`. Kör `node scripts/sync-skills.mjs` och committa. |
| Krock varje gång | Någon redigerar i `.claude/` i stället för i `.agents/`. Flytta ändringen från `.tmp/skills-backup/` till originalet. |
