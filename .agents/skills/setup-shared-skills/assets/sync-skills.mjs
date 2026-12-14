#!/usr/bin/env node
// Keeps shared agent skills and subagents in sync so Codex, Claude Code and Cursor use the same source files.
//
// Originals (edit these):
//   .agents/skills/<name>/      skill folders (Codex reads them directly)
//   .agents/agents/<name>.md    subagents (frontmatter name/description, instructions in the body)
//
// Derived (never edit by hand):
//   .claude/skills/<name>       relative symlink -> ../../.agents/skills/<name>
//   .claude/agents/<name>.md    relative symlink -> ../../.agents/agents/<name>.md
//   .codex/agents/<name>.toml   generated from .agents/agents/<name>.md
//
// Real folders and files placed directly in .claude/skills or .claude/agents are moved to .agents/.
// If the original already exists in .agents/ with different content, .agents/ wins and the copy is saved
// in .tmp/skills-backup/. Skills with `disable-model-invocation: true` get agents/openai.yaml with
// policy.allow_implicit_invocation: false. Skills or subagents anywhere else (subfolders, .cursor/skills,
// .cursor/agents) are reported as errors, except under path prefixes listed in .agents/sync-skills-ignore
// (one per line, # for comments) for folders that deliberately must stay where they are.
//
// Usage:
//   node <this script>                sync
//   node <this script> --check        change nothing, exit 1 if anything is out of sync
//   node <this script> --stage        sync and git-add the touched paths
//   node <this script> --pre-commit   sync and stage, but only if staged changes touch skills or subagents
//   node <this script> --pre-push     check, but only if the pushed commits touch skills or subagents
//                                     (reads the pre-push refs from stdin; checks always if there are none)
//   --quiet                           print only warnings and errors

import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const SKILLS_SRC = '.agents/skills';
const SKILLS_LINK = '.claude/skills';
const AGENTS_SRC = '.agents/agents';
const AGENTS_LINK = '.claude/agents';
const CODEX_AGENTS = '.codex/agents';
const BACKUP_ROOT = '.tmp/skills-backup';
const IGNORE_FILE = '.agents/sync-skills-ignore';
const GENERATED_MARK = '# GENERATED FILE';
const KNOWN_GENERATED_MARKS = [GENERATED_MARK, '# GENERERAD FIL'];
const ALLOWED_LOCATIONS = new Set([SKILLS_SRC, AGENTS_SRC, SKILLS_LINK, AGENTS_LINK, CODEX_AGENTS]);
const LOCATION_RE = /^((?:[^/]+\/)*?)\.(agents|claude|cursor|codex)\/(skills|agents)\//;
const IGNORED_NAMES = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini']);
const PREFIX = 'sync-skills:';

const SCRIPT_PATH = fs.realpathSync(fileURLToPath(import.meta.url));
const ROOT = findRoot();
const SCRIPT_REL = path.relative(ROOT, SCRIPT_PATH).split(path.sep).join('/');

const FLAGS = ['--check', '--stage', '--quiet', '--pre-commit', '--pre-push'];
const args = new Set(process.argv.slice(2));
const unknown = [...args].filter(arg => !FLAGS.includes(arg));
if (unknown.length > 0) {
  console.error(`${PREFIX} unknown flag: ${unknown.join(', ')}. Allowed: ${FLAGS.join(', ')}`);
  process.exit(2);
}
const PRE_COMMIT = args.has('--pre-commit');
const PRE_PUSH = args.has('--pre-push');
const CHECK = args.has('--check') || PRE_PUSH;
const STAGE = (args.has('--stage') || PRE_COMMIT) && !CHECK;
const QUIET = args.has('--quiet') || PRE_PUSH;

const actions = [];
const warnings = [];
const errors = [];
const touched = new Set();
let backupDir;

function findRoot() {
  try {
    const top = execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd: path.dirname(SCRIPT_PATH), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return fs.realpathSync(top);
  } catch {
    return fs.realpathSync(process.cwd());
  }
}

function git(gitArgs, options = {}) {
  return execFileSync('git', gitArgs, {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'], ...options,
  });
}

const lines = text => text.split(/\r?\n/).filter(Boolean);
const abs = rel => path.join(ROOT, rel);
const isRelevantPath = rel => LOCATION_RE.test(rel) || rel === SCRIPT_REL;

function lstat(rel) {
  try {
    return fs.lstatSync(abs(rel));
  } catch {
    return undefined;
  }
}

function exists(rel) {
  try {
    fs.statSync(abs(rel));
    return true;
  } catch {
    return false;
  }
}

function listDir(rel) {
  try {
    return fs.readdirSync(abs(rel)).filter(name => !name.startsWith('.')).sort();
  } catch {
    return [];
  }
}

function act(description, paths, fn) {
  actions.push(description);
  if (CHECK) {
    return;
  }
  fn();
  for (const p of paths) {
    touched.add(p);
  }
}

function ensureDir(rel) {
  fs.mkdirSync(abs(rel), {recursive: true});
}

function backupPath(rel) {
  if (!backupDir) {
    backupDir = path.posix.join(BACKUP_ROOT, new Date().toISOString().replace(/[:.]/g, '-'));
  }
  return path.posix.join(backupDir, rel);
}

function moveToBackup(rel) {
  const target = backupPath(rel);
  ensureDir(path.posix.dirname(target));
  fs.renameSync(abs(rel), abs(target));
  return target;
}

function relativeLink(linkRel, srcRel) {
  return path.posix.relative(path.posix.dirname(linkRel), srcRel);
}

function createLink(linkRel, srcRel, isDir) {
  ensureDir(path.posix.dirname(linkRel));
  fs.symlinkSync(relativeLink(linkRel, srcRel), abs(linkRel), isDir ? 'dir' : 'file');
}

function removePath(rel) {
  fs.rmSync(abs(rel), {recursive: true, force: true});
}

function realpath(rel) {
  try {
    return fs.realpathSync(abs(rel));
  } catch {
    return undefined;
  }
}

// True if rel or one of its parent folders is a symlink, i.e. the path does not live where it appears to.
function isRedirected(rel) {
  const real = realpath(rel);
  return real !== undefined && real !== path.join(ROOT, rel);
}

// Compares two files or folders recursively. Ignores .DS_Store and similar.
function sameContent(aRel, bRel) {
  const a = lstat(aRel);
  const b = lstat(bRel);
  if (!a || !b) {
    return false;
  }
  if (a.isSymbolicLink() || b.isSymbolicLink()) {
    return a.isSymbolicLink() && b.isSymbolicLink() &&
      fs.readlinkSync(abs(aRel)) === fs.readlinkSync(abs(bRel));
  }
  if (a.isDirectory() !== b.isDirectory()) {
    return false;
  }
  if (!a.isDirectory()) {
    return fs.readFileSync(abs(aRel)).equals(fs.readFileSync(abs(bRel)));
  }
  const entries = rel => fs.readdirSync(abs(rel)).filter(name => !IGNORED_NAMES.has(name)).sort();
  const aEntries = entries(aRel);
  const bEntries = entries(bRel);
  if (aEntries.join('\n') !== bEntries.join('\n')) {
    return false;
  }
  return aEntries.every(name => sameContent(path.posix.join(aRel, name), path.posix.join(bRel, name)));
}

// A symlink checked out as a plain file (Windows without core.symlinks) contains only the link target.
function isFlattenedLink(rel, expected) {
  const st = lstat(rel);
  if (!st?.isFile() || st.size > 1024) {
    return false;
  }
  return fs.readFileSync(abs(rel), 'utf8').trim() === expected;
}

/**
 * Makes linkDir/<name> a relative symlink to srcDir/<name> for every original,
 * and moves real folders and files from linkDir into srcDir.
 */
function syncLinks({srcDir, linkDir, isDir, label, accepts}) {
  if (lstat(srcDir)?.isSymbolicLink() || isRedirected(srcDir)) {
    errors.push(`${srcDir} is (or lies under) a symlink. Originals must live in a real ${srcDir}/ folder; migrate them first.`);
    return;
  }
  if (lstat(linkDir)?.isSymbolicLink()) {
    act(`Replaces folder symlink ${linkDir} with one symlink per ${label.replace(/s$/, '')}`, [linkDir], () => {
      fs.unlinkSync(abs(linkDir));
    });
    if (CHECK) {
      return;
    }
  } else if (isRedirected(linkDir)) {
    errors.push(`A parent folder of ${linkDir} is a symlink. Replace it with a real folder and run the sync again.`);
    return;
  }

  const isOriginal = st => st && !st.isSymbolicLink() && (isDir ? st.isDirectory() : st.isFile());

  for (const name of listDir(srcDir)) {
    const rel = path.posix.join(srcDir, name);
    const st = lstat(rel);
    if (st.isSymbolicLink()) {
      errors.push(`${rel} is a symlink. The original must be a real ${isDir ? 'folder' : 'file'} in ${srcDir}/.`);
    } else if (!isOriginal(st) || !accepts(name)) {
      if (st.isDirectory() && !isDir) {
        errors.push(`${rel}/ is a folder. Subfolders are not supported in ${srcDir}/; put ${label} directly in ${srcDir}/.`);
      } else {
        warnings.push(`${rel} skipped: expected ${isDir ? 'a folder' : 'a .md file'}.`);
      }
    }
  }

  for (const name of listDir(linkDir)) {
    const linkRel = path.posix.join(linkDir, name);
    const srcRel = path.posix.join(srcDir, name);
    const st = lstat(linkRel);
    const srcSt = lstat(srcRel);
    const expected = relativeLink(linkRel, srcRel);

    if (st.isSymbolicLink()) {
      const target = fs.readlinkSync(abs(linkRel));
      if (isOriginal(srcSt) && accepts(name)) {
        if (target !== expected) {
          act(`Re-points ${linkRel} -> ${expected}`, [linkRel], () => {
            fs.unlinkSync(abs(linkRel));
            createLink(linkRel, srcRel, isDir);
          });
        }
      } else if (!exists(linkRel)) {
        act(`Removes dangling symlink ${linkRel}`, [linkRel], () => fs.unlinkSync(abs(linkRel)));
      } else {
        errors.push(`${linkRel} points to ${target}, outside ${srcDir}/. Move the original to ${srcRel} and run the sync again.`);
      }
      continue;
    }

    if (isFlattenedLink(linkRel, expected)) {
      errors.push(`${linkRel} is a plain file containing "${expected}": symlinks were checked out as files. ` +
        'Enable symlinks (git config core.symlinks true, Windows Developer Mode) and check out again.');
      continue;
    }
    if (!isDir && st.isDirectory()) {
      errors.push(`${linkRel}/ is a folder. Subfolders are not supported; put ${label} directly in ${srcDir}/.`);
      continue;
    }
    if (isDir !== st.isDirectory() || !accepts(name)) {
      warnings.push(`${linkRel} skipped: expected ${isDir ? 'a folder' : 'a .md file'}.`);
      continue;
    }

    if (!srcSt) {
      act(`Moves ${linkRel} to ${srcRel} and links it`, [linkRel, srcRel], () => {
        ensureDir(srcDir);
        fs.renameSync(abs(linkRel), abs(srcRel));
        createLink(linkRel, srcRel, isDir);
      });
    } else if (!isOriginal(srcSt)) {
      errors.push(`${srcRel} is not a valid original. Fix it manually before the sync can move ${linkRel}.`);
    } else if (realpath(linkRel) === realpath(srcRel)) {
      errors.push(`${linkRel} and ${srcRel} are the same file system entry. Remove the extra symlink manually.`);
    } else if (sameContent(linkRel, srcRel)) {
      act(`Replaces the copy ${linkRel} with a symlink (identical to ${srcRel})`, [linkRel], () => {
        removePath(linkRel);
        createLink(linkRel, srcRel, isDir);
      });
    } else {
      act(`Conflict: ${linkRel} differs from ${srcRel}. ${srcDir}/ wins; the copy is saved in ${BACKUP_ROOT}/`, [linkRel], () => {
        const saved = moveToBackup(linkRel);
        warnings.push(`${linkRel} differed from ${srcRel}. The copy was saved in ${saved}. Move what you need into ${srcRel}.`);
        createLink(linkRel, srcRel, isDir);
      });
    }
  }

  for (const name of listDir(srcDir)) {
    const srcRel = path.posix.join(srcDir, name);
    const linkRel = path.posix.join(linkDir, name);
    if (isOriginal(lstat(srcRel)) && accepts(name) && !lstat(linkRel)) {
      act(`Creates symlink ${linkRel} -> ${relativeLink(linkRel, srcRel)}`, [linkRel], () => createLink(linkRel, srcRel, isDir));
    }
  }
}

// Minimal YAML frontmatter reader for top-level keys: plain, quoted and block scalars (| and >).
function parseFrontmatter(text) {
  const match = /^﻿?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  if (!match) {
    return undefined;
  }
  const fmLines = match[1].split(/\r?\n/);
  const data = {};
  for (let i = 0; i < fmLines.length; i++) {
    const keyMatch = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(fmLines[i]);
    if (!keyMatch) {
      continue;
    }
    const [, key, rawValue] = keyMatch;
    const value = rawValue.replace(/\s+#.*$/, '').trim();
    const block = /^([|>])([+-]?)$/.exec(value);
    if (block) {
      const collected = [];
      while (i + 1 < fmLines.length && (/^\s+\S/.test(fmLines[i + 1]) || fmLines[i + 1].trim() === '')) {
        collected.push(fmLines[++i]);
      }
      const indent = Math.min(...collected.filter(l => l.trim()).map(l => l.match(/^\s*/)[0].length));
      const stripped = collected.map(l => l.slice(indent));
      data[key] = block[1] === '|'
        ? stripped.join('\n').replace(/\s+$/, '')
        : stripped.join('\n').replace(/\s+$/, '').split(/\n{2,}/).map(p => p.replace(/\n/g, ' ')).join('\n');
    } else if (rawValue.trim().startsWith('"') && rawValue.trim().endsWith('"') && rawValue.trim().length >= 2) {
      data[key] = JSON.parse(rawValue.trim());
    } else if (rawValue.trim().startsWith("'") && rawValue.trim().endsWith("'") && rawValue.trim().length >= 2) {
      data[key] = rawValue.trim().slice(1, -1).replace(/''/g, "'");
    } else {
      data[key] = value;
    }
  }
  return {data, body: text.slice(match[0].length)};
}

function tomlEscape(text, multiline) {
  let out = '';
  for (const ch of text) {
    const code = ch.codePointAt(0);
    if (ch === '\\') {
      out += '\\\\';
    } else if (ch === '"') {
      out += '\\"';
    } else if (ch === '\n' && multiline) {
      out += '\n';
    } else if (ch === '\t') {
      out += multiline ? '\t' : '\\t';
    } else if (ch === '\n') {
      out += '\\n';
    } else if (code < 0x20 || code === 0x7f) {
      out += `\\u${code.toString(16).padStart(4, '0')}`;
    } else {
      out += ch;
    }
  }
  return out;
}

function renderCodexAgent(file, {name, description}, body) {
  const instructions = body.replace(/\r\n/g, '\n').replace(/^\n+/, '').replace(/\s+$/, '');
  return [
    `${GENERATED_MARK} – do not edit by hand.`,
    `# Source: ${AGENTS_SRC}/${file}. Edit the source and run: node ${SCRIPT_REL}`,
    `name = "${tomlEscape(name, false)}"`,
    `description = "${tomlEscape(description, false)}"`,
    `developer_instructions = """`,
    tomlEscape(instructions, true),
    `"""`,
    '',
  ].join('\n');
}

const isGenerated = text => KNOWN_GENERATED_MARKS.some(mark => text.startsWith(mark));

function syncCodexAgents() {
  if (isRedirected(AGENTS_SRC) || lstat(AGENTS_SRC)?.isSymbolicLink()) {
    return; // already reported by syncLinks
  }
  const expected = new Set();
  for (const file of listDir(AGENTS_SRC)) {
    const srcRel = path.posix.join(AGENTS_SRC, file);
    const st = lstat(srcRel);
    if (!file.endsWith('.md') || !st.isFile()) {
      continue;
    }
    const baseName = file.slice(0, -'.md'.length);
    const parsed = parseFrontmatter(fs.readFileSync(abs(srcRel), 'utf8'));
    if (!parsed || !parsed.data.name || !parsed.data.description) {
      errors.push(`${srcRel} lacks YAML frontmatter with name and description.`);
      continue;
    }
    if (parsed.data.name !== baseName) {
      errors.push(`${srcRel} has name "${parsed.data.name}". The name must equal the file name ("${baseName}").`);
      continue;
    }
    const tomlRel = path.posix.join(CODEX_AGENTS, `${baseName}.toml`);
    expected.add(`${baseName}.toml`);
    const content = renderCodexAgent(file, parsed.data, parsed.body);
    const tomlSt = lstat(tomlRel);
    const current = tomlSt?.isFile() ? fs.readFileSync(abs(tomlRel), 'utf8') : undefined;
    if (current === content) {
      continue;
    }
    if (tomlSt && !(current !== undefined && isGenerated(current))) {
      act(`Conflict: ${tomlRel} is not generated. ${srcRel} wins; the file is saved in ${BACKUP_ROOT}/`, [tomlRel], () => {
        const saved = moveToBackup(tomlRel);
        warnings.push(`${tomlRel} was not generated and has been replaced. The original was saved in ${saved}.`);
        fs.writeFileSync(abs(tomlRel), content);
      });
    } else {
      act(`${current === undefined ? 'Generates' : 'Updates'} ${tomlRel} from ${srcRel}`, [tomlRel], () => {
        ensureDir(CODEX_AGENTS);
        fs.writeFileSync(abs(tomlRel), content);
      });
    }
  }

  for (const file of listDir(CODEX_AGENTS)) {
    const rel = path.posix.join(CODEX_AGENTS, file);
    if (!file.endsWith('.toml') || expected.has(file) || !lstat(rel).isFile()) {
      continue;
    }
    if (isGenerated(fs.readFileSync(abs(rel), 'utf8'))) {
      act(`Removes ${rel}: its source in ${AGENTS_SRC}/ no longer exists`, [rel], () => fs.unlinkSync(abs(rel)));
    } else {
      warnings.push(`${rel} is a hand-written Codex agent. Move it to ${AGENTS_SRC}/${file.replace(/\.toml$/, '.md')} so all tools share it.`);
    }
  }
}

// Manual-only skills: disable-model-invocation (Claude Code, Cursor) and
// policy.allow_implicit_invocation (Codex) must agree.
function syncInvocationPolicy() {
  if (isRedirected(SKILLS_SRC) || lstat(SKILLS_SRC)?.isSymbolicLink()) {
    return; // already reported by syncLinks
  }
  for (const name of listDir(SKILLS_SRC)) {
    const dirRel = path.posix.join(SKILLS_SRC, name);
    const skillRel = path.posix.join(dirRel, 'SKILL.md');
    if (!lstat(dirRel)?.isDirectory()) {
      continue;
    }
    if (!lstat(skillRel)?.isFile()) {
      warnings.push(`${dirRel} has no SKILL.md.`);
      continue;
    }
    const parsed = parseFrontmatter(fs.readFileSync(abs(skillRel), 'utf8'));
    if (!parsed?.data.name || !parsed?.data.description) {
      warnings.push(`${skillRel} lacks frontmatter with name and description.`);
    } else if (parsed.data.name !== name) {
      warnings.push(`${skillRel} has name "${parsed.data.name}" but the folder is "${name}". Use the same name.`);
    }
    const manualOnly = String(parsed?.data['disable-model-invocation'] ?? '').toLowerCase() === 'true';
    const yamlRel = path.posix.join(dirRel, 'agents', 'openai.yaml');
    const yaml = lstat(yamlRel)?.isFile() ? fs.readFileSync(abs(yamlRel), 'utf8').replace(/\r\n/g, '\n') : undefined;
    const implicitDisabled = yaml !== undefined &&
      /^policy:\s*\n(?:[ \t]+.*\n)*?[ \t]+allow_implicit_invocation:\s*false\b/m.test(yaml);

    if (manualOnly && yaml === undefined) {
      act(`Creates ${yamlRel} with policy.allow_implicit_invocation: false`, [yamlRel], () => {
        ensureDir(path.posix.dirname(yamlRel));
        fs.writeFileSync(abs(yamlRel), 'policy:\n  allow_implicit_invocation: false\n');
      });
    } else if (manualOnly && !implicitDisabled) {
      errors.push(`${skillRel} has disable-model-invocation: true but ${yamlRel} lacks policy.allow_implicit_invocation: false.`);
    } else if (!manualOnly && implicitDisabled) {
      errors.push(`${yamlRel} disables implicit invocation but ${skillRel} lacks disable-model-invocation: true.`);
    }
  }
}

// Skills and subagents may only live in the root locations above.
function checkLocations() {
  let files;
  try {
    files = lines(git(['ls-files', '--cached', '--others', '--exclude-standard']));
  } catch {
    warnings.push('git is not available; skipped the check for skills and subagents outside the root locations.');
    return;
  }
  const exempt = lstat(IGNORE_FILE)?.isFile()
    ? lines(fs.readFileSync(abs(IGNORE_FILE), 'utf8')).map(l => l.replace(/#.*$/, '').trim().replace(/^\.\//, '').replace(/\/$/, '')).filter(Boolean)
    : [];
  const found = new Map();
  for (const file of files) {
    const match = LOCATION_RE.exec(file);
    if (!match || exempt.some(prefix => file === prefix || file.startsWith(`${prefix}/`))) {
      continue;
    }
    const location = match[0].slice(0, -1);
    if (!ALLOWED_LOCATIONS.has(location) && !location.startsWith(`${SKILLS_SRC}/`) && !location.startsWith(`${AGENTS_SRC}/`)) {
      found.set(location, (found.get(location) ?? 0) + 1);
    }
  }
  for (const [location, count] of found) {
    errors.push(`${location}/ contains ${count} file(s). Skills and subagents may only live in ${SKILLS_SRC}/ and ${AGENTS_SRC}/ ` +
      `at the repository root. Move them there (git mv), update references and run the sync again. ` +
      `If the folder must stay, add its path to ${IGNORE_FILE}.`);
  }
}

function stageTouched() {
  const paths = [...touched].filter(rel => lstat(rel) || git(['ls-files', '--', rel]).trim() !== '');
  if (paths.length > 0) {
    git(['add', '-A', '--', ...paths], {stdio: ['ignore', 'inherit', 'inherit']});
  }
}

function stagedChangesAreRelevant() {
  return lines(git(['diff', '--cached', '--name-only', '--no-renames'])).some(isRelevantPath);
}

function pushedChangesAreRelevant() {
  const refs = process.stdin.isTTY ? [] : lines(fs.readFileSync(0, 'utf8'));
  if (refs.length === 0) {
    return true; // no information about what is pushed: always check
  }
  const zero = sha => /^0+$/.test(sha);
  for (const ref of refs) {
    const [, localSha, , remoteSha] = ref.trim().split(/\s+/);
    if (!localSha || zero(localSha)) {
      continue; // deleted branch
    }
    let remoteKnown = false;
    if (remoteSha && !zero(remoteSha)) {
      try {
        git(['cat-file', '-e', `${remoteSha}^{commit}`]);
        remoteKnown = true;
      } catch {
        remoteKnown = false;
      }
    }
    const range = remoteKnown ? [`${remoteSha}..${localSha}`] : [localSha, '--not', '--remotes'];
    if (lines(git(['log', '--format=', '--name-only', '--no-renames', ...range])).some(isRelevantPath)) {
      return true;
    }
  }
  return false;
}

if (PRE_COMMIT && !stagedChangesAreRelevant()) {
  process.exit(0);
}
if (PRE_PUSH && !pushedChangesAreRelevant()) {
  process.exit(0);
}

syncLinks({srcDir: SKILLS_SRC, linkDir: SKILLS_LINK, isDir: true, label: 'skills', accepts: () => true});
syncLinks({srcDir: AGENTS_SRC, linkDir: AGENTS_LINK, isDir: false, label: 'subagents', accepts: name => name.endsWith('.md')});
syncCodexAgents();
syncInvocationPolicy();
checkLocations();

if (STAGE && errors.length === 0) {
  stageTouched();
}

for (const warning of warnings) {
  console.warn(`${PREFIX} warning: ${warning}`);
}
for (const error of errors) {
  console.error(`${PREFIX} error: ${error}`);
}
if (CHECK) {
  for (const action of actions) {
    console.error(`${PREFIX} out of sync: ${action}`);
  }
  if (actions.length > 0) {
    console.error(`${PREFIX} run "node ${SCRIPT_REL}" and commit the result.`);
  } else if (errors.length === 0 && !QUIET) {
    console.log(`${PREFIX} everything is in sync.`);
  }
  if (PRE_PUSH && (actions.length > 0 || errors.length > 0)) {
    console.error(`${PREFIX} push stopped. Fix the above, commit and push again.`);
  }
  process.exit(actions.length > 0 || errors.length > 0 ? 1 : 0);
}
if (!QUIET) {
  for (const action of actions) {
    console.log(`${PREFIX} ${action}`);
  }
  if (actions.length === 0 && errors.length === 0) {
    console.log(`${PREFIX} everything is already in sync.`);
  }
}
if (errors.length > 0 && PRE_COMMIT) {
  console.error(`${PREFIX} commit stopped. Fix the above and commit again.`);
}
process.exit(errors.length > 0 ? 1 : 0);
