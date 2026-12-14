#!/usr/bin/env node
// Read-only inventory before setting up shared skills: environment, hook managers, CI host,
// every skill and subagent location in the repository, duplicates and references to old paths.
//
// Usage: node inventory.mjs [--target <dir>] [--json]

import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const JSON_OUT = argv.includes('--json');
const targetIndex = argv.indexOf('--target');
const target = path.resolve(targetIndex >= 0 ? argv[targetIndex + 1] : process.cwd());

function git(args, cwd = ROOT) {
  return execFileSync('git', args, {cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore']}).trim();
}
function tryGit(args) {
  try {
    return git(args);
  } catch {
    return '';
  }
}

let ROOT;
try {
  ROOT = fs.realpathSync(git(['rev-parse', '--show-toplevel'], target));
} catch {
  console.error(`${target} is not inside a git repository.`);
  process.exit(1);
}

const abs = rel => path.join(ROOT, rel);
const exists = rel => fs.existsSync(abs(rel));
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', 'out', 'target', 'vendor', '.venv', 'venv', '__pycache__',
  '.next', '.nuxt', '.gradle', '.idea', '.tmp', 'coverage', '.cache', 'bower_components', 'Pods']);
const LOCATION_RE = /(^|\/)\.(agents|claude|cursor|codex)\/(skills|agents)$/;
const ROOT_LOCATIONS = new Set(['.agents/skills', '.agents/agents', '.claude/skills', '.claude/agents', '.codex/agents']);

function parseFrontmatter(text) {
  const match = /^﻿?---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!match) {
    return {};
  }
  const data = {};
  for (const line of match[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (kv) {
      data[kv[1]] = kv[2].trim().replace(/^(['"])(.*)\1$/, '$2');
    }
  }
  return data;
}

function hashPath(p) {
  const hash = createHash('sha1');
  const walk = current => {
    const st = fs.lstatSync(current);
    if (st.isSymbolicLink()) {
      hash.update(`L:${fs.readlinkSync(current)}`);
    } else if (st.isDirectory()) {
      for (const name of fs.readdirSync(current).filter(n => n !== '.DS_Store').sort()) {
        hash.update(`D:${name}`);
        walk(path.join(current, name));
      }
    } else {
      hash.update(fs.readFileSync(current));
    }
  };
  walk(p);
  return hash.digest('hex').slice(0, 10);
}

// Find every .agents|.claude|.cursor|.codex /skills|agents folder.
const locations = [];
(function walk(rel, depth) {
  if (depth > 8) {
    return;
  }
  let entries;
  try {
    entries = fs.readdirSync(abs(rel || '.'), {withFileTypes: true});
  } catch {
    return;
  }
  for (const entry of entries) {
    const childRel = rel ? `${rel}/${entry.name}` : entry.name;
    if (SKIP_DIRS.has(entry.name)) {
      continue;
    }
    if (LOCATION_RE.test(childRel)) {
      locations.push(childRel);
    }
    if (entry.isDirectory() && !entry.isSymbolicLink()) {
      walk(childRel, depth + 1);
    }
  }
})('', 0);

const describeEntry = rel => {
  const st = fs.lstatSync(abs(rel));
  if (st.isSymbolicLink()) {
    const linkTarget = fs.readlinkSync(abs(rel));
    let resolved = null;
    try {
      resolved = path.relative(ROOT, fs.realpathSync(abs(rel)));
    } catch {
      resolved = null;
    }
    return {kind: 'symlink', linkTarget, resolved, dangling: resolved === null};
  }
  return {kind: st.isDirectory() ? 'dir' : 'file'};
};

const skills = [];
const agents = [];
for (const location of locations.sort()) {
  const isSkills = location.endsWith('/skills');
  const locEntry = describeEntry(location);
  for (const name of fs.readdirSync(abs(location)).filter(n => !n.startsWith('.')).sort()) {
    const rel = `${location}/${name}`;
    const entry = describeEntry(rel);
    const realPath = entry.kind === 'symlink' ? (entry.resolved === null ? null : abs(entry.resolved)) : abs(rel);
    const item = {
      name, path: rel, location, locationIsSymlink: locEntry.kind === 'symlink', rootLocation: ROOT_LOCATIONS.has(location), ...entry,
    };
    if (isSkills) {
      const skillMd = realPath && fs.existsSync(path.join(realPath, 'SKILL.md')) ? path.join(realPath, 'SKILL.md') : null;
      const fm = skillMd ? parseFrontmatter(fs.readFileSync(skillMd, 'utf8')) : {};
      const yamlPath = realPath ? path.join(realPath, 'agents', 'openai.yaml') : null;
      const yaml = yamlPath && fs.existsSync(yamlPath) ? fs.readFileSync(yamlPath, 'utf8') : '';
      skills.push({
        ...item,
        hasSkillMd: Boolean(skillMd),
        frontmatterName: fm.name ?? null,
        description: fm.description ? fm.description.slice(0, 140) : null,
        disableModelInvocation: String(fm['disable-model-invocation'] ?? '').toLowerCase() === 'true',
        codexImplicitDisabled: /allow_implicit_invocation:\s*false/.test(yaml),
        hash: realPath && fs.existsSync(realPath) ? hashPath(realPath) : null,
      });
    } else {
      const isToml = name.endsWith('.toml');
      const text = realPath && fs.existsSync(realPath) && fs.statSync(realPath).isFile() ? fs.readFileSync(realPath, 'utf8') : '';
      const fm = isToml ? {name: /^name\s*=\s*"([^"]*)"/m.exec(text)?.[1]} : parseFrontmatter(text);
      agents.push({
        ...item,
        format: isToml ? 'codex-toml' : name.endsWith('.md') ? 'markdown' : 'other',
        frontmatterName: fm.name ?? null,
        nameMatchesFile: fm.name === name.replace(/\.(md|toml)$/, ''),
        generated: /^# (GENERATED FILE|GENERERAD FIL)/.test(text),
        hash: text ? createHash('sha1').update(text).digest('hex').slice(0, 10) : null,
      });
    }
  }
}

// Other SKILL.md files outside the known locations (e.g. skills/ or docs/skills/).
const strayFiles = tryGit(['ls-files', '--cached', '--others', '--exclude-standard', '*SKILL.md']).split('\n').filter(Boolean)
  .filter(file => !locations.some(location => file.startsWith(`${location}/`)));

// Duplicates: same name in several places, real copies only (symlinks point at one of them).
function duplicates(items, keyFn) {
  const groups = new Map();
  for (const item of items.filter(i => i.kind !== 'symlink')) {
    const key = keyFn(item);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups.entries()].filter(([, list]) => list.length > 1).map(([name, list]) => ({
    name, identical: new Set(list.map(i => i.hash)).size === 1, paths: list.map(i => i.path),
  }));
}

// References to non-root locations that must be rewritten after moving.
const oldPrefixes = [...new Set(locations.filter(l => !ROOT_LOCATIONS.has(l)))];
const references = [];
for (const prefix of oldPrefixes) {
  const hits = tryGit(['grep', '-I', '-l', '-F', '-e', `${prefix}/`, '--', '.', ':(exclude)*.lock', ':(exclude)package-lock.json'])
    .split('\n').filter(Boolean).filter(file => !file.startsWith(`${prefix}/`));
  if (hits.length > 0) {
    references.push({prefix, files: hits.slice(0, 30), total: hits.length});
  }
}

// Environment
const remotes = tryGit(['remote', '-v']);
const hookManagers = [];
const hooksPath = tryGit(['config', '--get', 'core.hooksPath']);
const packageJson = exists('package.json') ? fs.readFileSync(abs('package.json'), 'utf8') : '';
if (tryGit(['ls-files', '.husky']) || /"husky"/.test(packageJson)) {
  hookManagers.push('husky');
}
if (['lefthook.yml', 'lefthook.yaml', '.lefthook.yml', '.lefthook.yaml'].some(exists)) {
  hookManagers.push('lefthook');
}
if (exists('.pre-commit-config.yaml')) {
  hookManagers.push('pre-commit');
}
if (/"simple-git-hooks"/.test(packageJson)) {
  hookManagers.push('simple-git-hooks');
}
function isIgnored(rel) {
  try {
    git(['check-ignore', '-q', rel]);
    return true;
  } catch {
    return false;
  }
}
const ignoredProbes = ['.agents/skills/probe/SKILL.md', '.agents/agents/probe.md', '.claude/skills/probe', '.claude/agents/probe.md', '.codex/agents/probe.toml']
  .filter(isIgnored);

const result = {
  root: ROOT,
  branch: tryGit(['branch', '--show-current']),
  dirtyFiles: tryGit(['status', '--porcelain']).split('\n').filter(Boolean).length,
  node: process.version,
  ci: {
    gitlabCi: exists('.gitlab-ci.yml'),
    githubWorkflows: exists('.github/workflows'),
    remoteHost: /github\.com[:/]/i.test(remotes) ? 'github' : /gitlab/i.test(remotes) ? 'gitlab' : remotes ? 'other' : 'none',
  },
  hooks: {coreHooksPath: hooksPath || null, managers: hookManagers},
  existingSetup: {
    syncScript: ['scripts/sync-skills.mjs', 'tools/sync-skills.mjs'].filter(exists),
    claudeSkillsIsSymlink: exists('.claude/skills') && fs.lstatSync(abs('.claude/skills')).isSymbolicLink(),
    agentsSkillsIsSymlink: exists('.agents/skills') && fs.lstatSync(abs('.agents/skills')).isSymbolicLink(),
    codexConfigInsideSkills: exists('.agents/skills/.codex'),
  },
  ignoredButMustBeCommitted: ignoredProbes,
  locations: locations.map(l => ({
    path: l, root: ROOT_LOCATIONS.has(l), ignoredByGit: isIgnored(l), tracked: tryGit(['ls-files', '--', l]) !== '', ...describeEntry(l),
  })),
  skills,
  agents,
  duplicateSkills: duplicates(skills, s => s.name),
  duplicateAgents: duplicates(agents.filter(a => !a.generated), a => a.name.replace(/\.(md|toml)$/, '')),
  straySkillFiles: strayFiles,
  referencesToOldLocations: references,
};

if (JSON_OUT) {
  console.log(JSON.stringify(result, null, 2));
  process.exit(0);
}

const out = [];
out.push(`# Inventory: ${result.root}`, '');
out.push(`- Branch: ${result.branch || '(detached)'}; uncommitted files: ${result.dirtyFiles}; node ${result.node}`);
out.push(`- CI: .gitlab-ci.yml=${result.ci.gitlabCi}, .github/workflows=${result.ci.githubWorkflows}, remote=${result.ci.remoteHost}`);
out.push(`- Hooks: core.hooksPath=${result.hooks.coreHooksPath ?? '(unset)'}; managers: ${result.hooks.managers.join(', ') || 'none'}`);
out.push(`- Existing sync script: ${result.existingSetup.syncScript.join(', ') || 'none'}; ` +
  `.claude/skills is symlink: ${result.existingSetup.claudeSkillsIsSymlink}; .agents/skills is symlink: ${result.existingSetup.agentsSkillsIsSymlink}`);
if (result.existingSetup.codexConfigInsideSkills) {
  out.push('- .agents/skills/.codex exists: Codex never reads config there (see references/tool-discovery.md).');
}
if (result.ignoredButMustBeCommitted.length > 0) {
  out.push(`- Ignored by .gitignore but must be committed: ${result.ignoredButMustBeCommitted.join(', ')}`);
}
out.push('', '## Locations', '');
for (const l of result.locations) {
  const notes = [l.kind === 'symlink' ? `symlink -> ${l.linkTarget}` : '', l.tracked ? '' : 'untracked', l.ignoredByGit ? 'ignored by git' : '']
    .filter(Boolean).join(', ');
  out.push(`- ${l.path}${notes ? ` (${notes})` : ''}${l.root ? '' : '  ← must move to the root or be listed in .agents/sync-skills-ignore'}`);
}
out.push('', '## Skills', '', '| Name | Path | Kind | Manual (Claude/Codex) | Hash |', '|---|---|---|---|---|');
for (const s of skills) {
  const kind = s.kind === 'symlink' ? `symlink -> ${s.linkTarget}${s.dangling ? ' (dangling)' : ''}` : s.kind;
  const nameNote = s.frontmatterName && s.frontmatterName !== s.name ? ` (name: ${s.frontmatterName})` : '';
  out.push(`| ${s.name}${nameNote} | ${s.path} | ${kind}${s.hasSkillMd ? '' : ', no SKILL.md'} | ${s.disableModelInvocation}/${s.codexImplicitDisabled} | ${s.hash ?? '-'} |`);
}
out.push('', '## Subagents', '', '| File | Path | Kind | Format | Name matches file | Hash |', '|---|---|---|---|---|---|');
for (const a of agents) {
  const kind = a.kind === 'symlink' ? `symlink -> ${a.linkTarget}${a.dangling ? ' (dangling)' : ''}` : a.kind;
  out.push(`| ${a.name} | ${a.path} | ${kind}${a.generated ? ', generated' : ''} | ${a.format} | ${a.nameMatchesFile} | ${a.hash ?? '-'} |`);
}
const dupLines = [...result.duplicateSkills, ...result.duplicateAgents]
  .map(d => `- ${d.name}: ${d.identical ? 'identical' : 'DIFFERENT'} — ${d.paths.join(', ')}`);
out.push('', '## Duplicates', '', ...(dupLines.length > 0 ? dupLines : ['- none']));
out.push('', '## SKILL.md outside the known locations', '', ...(strayFiles.length > 0 ? strayFiles.map(f => `- ${f}`) : ['- none']));
out.push('', '## References to locations that will move', '');
if (references.length === 0) {
  out.push('- none');
}
for (const ref of references) {
  out.push(`- ${ref.prefix}/ (${ref.total} files): ${ref.files.join(', ')}${ref.total > ref.files.length ? ', …' : ''}`);
}
console.log(out.join('\n'));
