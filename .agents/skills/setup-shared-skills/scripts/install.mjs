#!/usr/bin/env node
// Installs the shared skills setup into a git repository: the sync script, git hooks, a CI check
// and a .gitignore entry for backups. Does not migrate existing skills; see SKILL.md.
//
// Usage:
//   node install.mjs [--target <dir>] [--ci auto|github|gitlab|none] [--hooks auto|githooks|none]
//                    [--script-path scripts/sync-skills.mjs] [--gitlab-stage test]
//                    [--gitlab-file .gitlab/ci/agent-skills-sync.yml] [--enable-hooks] [--force] [--dry-run]
//
// Existing files with other content are never overwritten without --force; they are reported instead.

import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS = path.join(SKILL_DIR, 'assets');

const options = {
  target: process.cwd(),
  ci: 'auto',
  hooks: 'auto',
  'script-path': 'scripts/sync-skills.mjs',
  'gitlab-stage': 'test',
  'gitlab-file': '.gitlab/ci/agent-skills-sync.yml',
  'enable-hooks': false,
  force: false,
  'dry-run': false,
};
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const key = argv[i].replace(/^--/, '');
  if (!(key in options) || !argv[i].startsWith('--')) {
    console.error(`Unknown argument: ${argv[i]}`);
    process.exit(2);
  }
  if (typeof options[key] === 'boolean') {
    options[key] = true;
  } else {
    options[key] = argv[++i];
  }
}
const DRY = options['dry-run'];

const report = {written: [], unchanged: [], skipped: [], notes: []};

function git(args, cwd = ROOT) {
  return execFileSync('git', args, {cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']}).trim();
}

let ROOT;
try {
  ROOT = git(['rev-parse', '--show-toplevel'], path.resolve(options.target));
} catch {
  console.error(`${options.target} is not inside a git repository.`);
  process.exit(1);
}

const abs = rel => path.join(ROOT, rel);
const fileExists = rel => fs.existsSync(abs(rel));
const SCRIPT = options['script-path'].replace(/^\.\//, '');

function fill(template) {
  return template
    .replaceAll('__SYNC_SCRIPT__', SCRIPT)
    .replaceAll('__STAGE__', options['gitlab-stage'])
    .replaceAll('__CI_FILE__', options['gitlab-file']);
}

function writeFile(rel, content, {executable = false} = {}) {
  if (fileExists(rel)) {
    const current = fs.readFileSync(abs(rel), 'utf8');
    if (current === content) {
      report.unchanged.push(rel);
      return true;
    }
    if (!options.force) {
      report.skipped.push(`${rel} exists with other content (use --force to overwrite, or merge by hand)`);
      return false;
    }
  }
  if (!DRY) {
    fs.mkdirSync(path.dirname(abs(rel)), {recursive: true});
    fs.writeFileSync(abs(rel), content);
    if (executable) {
      fs.chmodSync(abs(rel), 0o755);
    }
  }
  report.written.push(rel);
  return true;
}

function detectHookManager() {
  const found = [];
  let hooksPath = '';
  try {
    hooksPath = git(['config', '--get', 'core.hooksPath']);
  } catch {
    // not set
  }
  if (hooksPath && hooksPath.replace(/\/$/, '') !== '.githooks') {
    found.push(`core.hooksPath=${hooksPath}`);
  }
  let pkgText = '';
  if (fileExists('package.json')) {
    pkgText = fs.readFileSync(abs('package.json'), 'utf8');
  }
  let huskyTracked = '';
  try {
    huskyTracked = git(['ls-files', '.husky']);
  } catch {
    // ignore
  }
  if (huskyTracked || /"husky"/.test(pkgText)) {
    found.push('husky');
  }
  for (const file of ['lefthook.yml', 'lefthook.yaml', '.lefthook.yml', '.lefthook.yaml']) {
    if (fileExists(file)) {
      found.push(`lefthook (${file})`);
    }
  }
  if (fileExists('.pre-commit-config.yaml')) {
    found.push('pre-commit (.pre-commit-config.yaml)');
  }
  if (/"simple-git-hooks"/.test(pkgText)) {
    found.push('simple-git-hooks (package.json)');
  }
  return found;
}

function detectCi() {
  const hosts = new Set();
  if (fileExists('.gitlab-ci.yml')) {
    hosts.add('gitlab');
  }
  if (fileExists('.github/workflows')) {
    hosts.add('github');
  }
  if (hosts.size === 0) {
    let remotes = '';
    try {
      remotes = git(['remote', '-v']);
    } catch {
      // no remotes
    }
    if (/github\.com[:/]/i.test(remotes)) {
      hosts.add('github');
    }
    if (/gitlab/i.test(remotes)) {
      hosts.add('gitlab');
    }
  }
  return [...hosts];
}

// 1. Sync script
writeFile(SCRIPT, fs.readFileSync(path.join(ASSETS, 'sync-skills.mjs'), 'utf8'), {executable: true});

// 2. Git hooks
let hooks = options.hooks;
if (hooks === 'auto') {
  const managers = detectHookManager();
  if (managers.length > 0) {
    hooks = 'none';
    report.notes.push(`Hook manager found: ${managers.join(', ')}. No .githooks/ installed. ` +
      `Add "node ${SCRIPT} --pre-commit" to pre-commit and "node ${SCRIPT} --pre-push" to pre-push ` +
      '(see references/hooks-and-ci.md).');
  } else {
    hooks = 'githooks';
  }
}
if (hooks === 'githooks') {
  for (const hook of ['pre-commit', 'pre-push']) {
    const ok = writeFile(`.githooks/${hook}`, fill(fs.readFileSync(path.join(ASSETS, 'githooks', hook), 'utf8')), {executable: true});
    if (!ok) {
      report.notes.push(`Add "node ${SCRIPT} --${hook}" to the existing .githooks/${hook} by hand.`);
    }
  }
  // Git LFS installs its hooks in .git/hooks, which core.hooksPath bypasses. pre-push calls LFS itself.
  let usesLfs = false;
  try {
    git(['grep', '-q', 'filter=lfs', '--', '.gitattributes', '**/.gitattributes']);
    usesLfs = true;
  } catch {
    usesLfs = false;
  }
  if (usesLfs) {
    const lfsTemplate = fs.readFileSync(path.join(ASSETS, 'githooks', 'lfs-hook'), 'utf8');
    for (const hook of ['post-checkout', 'post-commit', 'post-merge']) {
      writeFile(`.githooks/${hook}`, lfsTemplate.replaceAll('__HOOK__', hook), {executable: true});
    }
    report.notes.push('The repository uses Git LFS: .githooks/ calls git lfs in pre-push, post-checkout, post-commit and post-merge.');
  }
  const gitDir = git(['rev-parse', '--git-common-dir']);
  const localHooksDir = path.resolve(ROOT, gitDir, 'hooks');
  const localHooks = fs.existsSync(localHooksDir)
    ? fs.readdirSync(localHooksDir).filter(name => !name.endsWith('.sample'))
    : [];
  if (localHooks.length > 0) {
    report.notes.push(`Local hooks in ${localHooksDir} stop running once core.hooksPath is set: ${localHooks.join(', ')}. ` +
      'Move what is still needed into .githooks/.');
  }
  if (options['enable-hooks']) {
    if (!DRY) {
      git(['config', 'core.hooksPath', '.githooks']);
    }
    report.notes.push('Set core.hooksPath=.githooks in this clone (shared by all its worktrees).');
  } else {
    report.notes.push('Hooks are not active yet. Each clone runs once: git config core.hooksPath .githooks');
  }
}

// 3. CI check
let ci = options.ci;
if (ci === 'auto') {
  const hosts = detectCi();
  if (hosts.length === 1) {
    ci = hosts[0];
  } else {
    ci = 'none';
    report.notes.push(hosts.length === 0
      ? 'Could not tell whether the project uses GitHub or GitLab. Run again with --ci github or --ci gitlab.'
      : `Found both ${hosts.join(' and ')}. Run again with --ci github or --ci gitlab.`);
  }
}
if (ci === 'github') {
  writeFile('.github/workflows/agent-skills-sync.yml', fill(fs.readFileSync(path.join(ASSETS, 'ci', 'github-workflow.yml'), 'utf8')));
} else if (ci === 'gitlab') {
  const ciFile = options['gitlab-file'];
  writeFile(ciFile, fill(fs.readFileSync(path.join(ASSETS, 'ci', 'gitlab-ci.yml'), 'utf8')));
  const main = fileExists('.gitlab-ci.yml') ? fs.readFileSync(abs('.gitlab-ci.yml'), 'utf8') : '';
  if (!main.includes(ciFile)) {
    report.notes.push(`Include ${ciFile} from .gitlab-ci.yml (include: - local: '${ciFile}') and check that stage ` +
      `"${options['gitlab-stage']}" exists in its stages list.`);
  }
}

// 4. Ignore backups
let ignored = false;
try {
  git(['check-ignore', '-q', '.tmp/skills-backup/probe']);
  ignored = true;
} catch {
  ignored = false;
}
if (!ignored) {
  const current = fileExists('.gitignore') ? fs.readFileSync(abs('.gitignore'), 'utf8') : '';
  const addition = `${current && !current.endsWith('\n') ? '\n' : ''}\n# Backups from ${SCRIPT}\n/.tmp/skills-backup/\n`;
  if (!DRY) {
    fs.writeFileSync(abs('.gitignore'), current + addition);
  }
  report.written.push('.gitignore (added /.tmp/skills-backup/)');
}

// 5. Paths that must be committed must not be ignored
for (const probe of ['.agents/skills/probe/SKILL.md', '.agents/agents/probe.md', '.claude/skills/probe', '.claude/agents/probe.md', '.codex/agents/probe.toml']) {
  try {
    git(['check-ignore', '-q', probe]);
    report.notes.push(`${path.posix.dirname(probe)}/ is ignored by .gitignore but must be committed. Narrow the ignore rule.`);
  } catch {
    // not ignored: good
  }
}

const out = [`Repository: ${ROOT}${DRY ? ' (dry run, nothing written)' : ''}`, `Hooks: ${hooks}`, `CI: ${ci}`];
for (const [title, items] of Object.entries({Written: report.written, Unchanged: report.unchanged, Skipped: report.skipped, 'Next steps': report.notes})) {
  if (items.length > 0) {
    out.push('', `${title}:`, ...items.map(item => `  - ${item}`));
  }
}
console.log(out.join('\n'));
process.exit(report.skipped.length > 0 ? 3 : 0);
