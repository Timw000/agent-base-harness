#!/usr/bin/env node
// Self-test: installs the setup in a throwaway repository and runs every sync scenario through real
// git commits and pushes. Touches nothing outside a temporary folder.
//
// Usage: node selftest.mjs [--keep]   (--keep leaves the temporary folder for inspection)

import {execFileSync, spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const KEEP = process.argv.includes('--keep');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'shared-skills-selftest-')));
const repo = path.join(tmp, 'repo');
const remote = path.join(tmp, 'remote.git');

let failures = 0;
let passed = 0;

function run(cmd, args, {cwd = repo, input, allowFail = false} = {}) {
  const res = spawnSync(cmd, args, {cwd, input, encoding: 'utf8'});
  if (!allowFail && res.status !== 0) {
    throw new Error(`${cmd} ${args.join(' ')} failed (${res.status}):\n${res.stdout}\n${res.stderr}`);
  }
  return res;
}
const git = (...args) => run('git', args);
const gitTry = (...args) => run('git', args, {allowFail: true});
const sync = (...args) => run('node', ['scripts/sync-skills.mjs', ...args], {allowFail: true});
const p = rel => path.join(repo, rel);
const write = (rel, text) => {
  fs.mkdirSync(path.dirname(p(rel)), {recursive: true});
  fs.writeFileSync(p(rel), text);
};
const isLink = rel => {
  try {
    return fs.lstatSync(p(rel)).isSymbolicLink();
  } catch {
    return false;
  }
};
const isRealDir = rel => {
  try {
    const st = fs.lstatSync(p(rel));
    return st.isDirectory() && !st.isSymbolicLink();
  } catch {
    return false;
  }
};
const exists = rel => fs.existsSync(p(rel));
const skill = (name, extra = '') => `---\nname: ${name}\ndescription: Test skill ${name}.\n${extra}---\n\n# ${name}\n`;
const agent = (name, body = 'Review the code.') => `---\nname: ${name}\ndescription: "Agent ${name} with \\"quotes\\"."\n---\n\n${body}\n`;
const commit = msg => run('git', ['commit', '-q', '-m', msg], {allowFail: true});
const tracked = rel => git('ls-files', '-s', '--', rel).stdout.trim();

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`ok   ${name}`);
  } catch (error) {
    failures++;
    console.log(`FAIL ${name}\n     ${String(error.message).split('\n').join('\n     ')}`);
  }
}
function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

try {
  fs.mkdirSync(repo);
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Selftest');
  git('config', 'user.email', 'selftest@example.invalid');
  git('config', 'core.symlinks', 'true');
  run('git', ['init', '-q', '--bare', remote], {cwd: tmp});
  git('remote', 'add', 'origin', remote);
  write('README.md', '# Test\n');
  git('add', '.');
  git('commit', '-q', '-m', 'init');
  git('push', '-q', 'origin', 'main');

  test('install writes script, hooks, CI and .gitignore', () => {
    const res = run('node', [path.join(SKILL_DIR, 'scripts', 'install.mjs'), '--ci', 'github', '--enable-hooks']);
    assert(exists('scripts/sync-skills.mjs'), 'sync script missing');
    assert(fs.statSync(p('.githooks/pre-commit')).mode & 0o100, 'pre-commit not executable');
    assert(fs.readFileSync(p('.githooks/pre-push'), 'utf8').includes('"scripts/sync-skills.mjs" --pre-push'), 'placeholder not filled');
    assert(exists('.github/workflows/agent-skills-sync.yml'), 'workflow missing');
    assert(git('config', 'core.hooksPath').stdout.trim() === '.githooks', 'hooksPath not set');
    assert(gitTry('check-ignore', '-q', '.tmp/skills-backup/x').status === 0, 'backups not ignored');
    const again = run('node', [path.join(SKILL_DIR, 'scripts', 'install.mjs'), '--ci', 'github']);
    assert(!again.stdout.includes('Written:\n  - scripts'), `install not idempotent:\n${res.stdout}\n${again.stdout}`);
    git('add', '-A');
    assert(commit('install').status === 0, 'commit failed');
  });

  test('gitlab CI fragment gets stage and script path', () => {
    run('node', [path.join(SKILL_DIR, 'scripts', 'install.mjs'), '--ci', 'gitlab', '--gitlab-stage', 'preconditions', '--dry-run']);
    const out = run('node', [path.join(SKILL_DIR, 'scripts', 'install.mjs'), '--ci', 'gitlab', '--gitlab-stage', 'preconditions']).stdout;
    const text = fs.readFileSync(p('.gitlab/ci/agent-skills-sync.yml'), 'utf8');
    assert(text.includes('stage: preconditions') && text.includes('node scripts/sync-skills.mjs --check'), text);
    assert(out.includes("include: - local: '.gitlab/ci/agent-skills-sync.yml'"), out);
    fs.rmSync(p('.gitlab'), {recursive: true});
  });

  test('skill added only in .claude/skills is moved and linked in the same commit', () => {
    write('.claude/skills/alpha/SKILL.md', skill('alpha'));
    write('.claude/skills/alpha/scripts/run.sh', 'echo hi\n');
    git('add', '-A');
    const res = commit('alpha');
    assert(res.status === 0, res.stderr);
    assert(isRealDir('.agents/skills/alpha') && isLink('.claude/skills/alpha'), 'not moved/linked');
    assert(fs.readlinkSync(p('.claude/skills/alpha')) === '../../.agents/skills/alpha', 'link not relative');
    assert(tracked('.claude/skills/alpha').startsWith('120000'), 'link not committed as symlink');
    assert(tracked('.agents/skills/alpha/scripts/run.sh') !== '', 'original not committed');
    assert(git('status', '--porcelain').stdout.trim() === '', 'working tree not clean after commit');
  });

  test('skill added only in .agents/skills gets a link', () => {
    write('.agents/skills/beta/SKILL.md', skill('beta'));
    git('add', '-A');
    assert(commit('beta').status === 0, 'commit failed');
    assert(isLink('.claude/skills/beta') && tracked('.claude/skills/beta').startsWith('120000'), 'link missing');
  });

  test('identical copy in .claude/skills is replaced with a link', () => {
    fs.unlinkSync(p('.claude/skills/beta'));
    fs.cpSync(p('.agents/skills/beta'), p('.claude/skills/beta'), {recursive: true});
    git('add', '-A');
    assert(commit('copy').status === 0, 'commit failed');
    assert(isLink('.claude/skills/beta'), 'copy not replaced');
    assert(!exists('.tmp/skills-backup'), 'identical copy should not be backed up');
  });

  test('different copy: .agents wins and the copy is backed up', () => {
    fs.unlinkSync(p('.claude/skills/beta'));
    write('.claude/skills/beta/SKILL.md', skill('beta', 'extra: changed\n'));
    git('add', '-A');
    const res = commit('conflict');
    assert(res.status === 0, res.stderr);
    assert(isLink('.claude/skills/beta'), 'link not restored');
    assert(!fs.readFileSync(p('.agents/skills/beta/SKILL.md'), 'utf8').includes('changed'), '.agents did not win');
    const backups = fs.readdirSync(p('.tmp/skills-backup'));
    assert(backups.length === 1, 'no backup');
    assert(gitTry('ls-files', '--error-unmatch', '.tmp').status !== 0, 'backup was committed');
  });

  test('manual-only skill gets agents/openai.yaml', () => {
    write('.agents/skills/gamma/SKILL.md', skill('gamma', 'disable-model-invocation: true\n'));
    git('add', '-A');
    assert(commit('gamma').status === 0, 'commit failed');
    assert(fs.readFileSync(p('.agents/skills/gamma/agents/openai.yaml'), 'utf8').includes('allow_implicit_invocation: false'), 'yaml missing');
    assert(tracked('.agents/skills/gamma/agents/openai.yaml') !== '', 'yaml not committed');
  });

  test('policy mismatch blocks the commit', () => {
    write('.agents/skills/beta/agents/openai.yaml', 'policy:\n  allow_implicit_invocation: false\n');
    git('add', '-A');
    const res = commit('mismatch');
    assert(res.status !== 0 && res.stderr.includes('disable-model-invocation'), `expected block:\n${res.stderr}`);
    git('reset', '-q');
    fs.rmSync(p('.agents/skills/beta/agents'), {recursive: true});
  });

  test('subagent added in .claude/agents is moved, linked and generated for Codex', () => {
    write('.claude/agents/reviewer.md', agent('reviewer', 'Line with """ triple quotes and a \\ backslash.'));
    git('add', '-A');
    const res = commit('agent');
    assert(res.status === 0, res.stderr);
    assert(exists('.agents/agents/reviewer.md') && isLink('.claude/agents/reviewer.md'), 'not moved/linked');
    const toml = fs.readFileSync(p('.codex/agents/reviewer.toml'), 'utf8');
    assert(toml.startsWith('# GENERATED FILE'), 'header missing');
    assert(tracked('.codex/agents/reviewer.toml') !== '', 'toml not committed');
    const python = ['python3.13', 'python3.12', 'python3.11', 'python3']
      .find(bin => spawnSync(bin, ['-I', '-c', 'import tomllib'], {encoding: 'utf8'}).status === 0);
    const py = python && spawnSync(python, ['-I', '-c', 'import sys,tomllib;d=tomllib.load(open(sys.argv[1],"rb"));print(d["name"]);print(d["developer_instructions"])', p('.codex/agents/reviewer.toml')], {encoding: 'utf8'});
    if (py && py.status === 0) {
      assert(py.stdout.includes('reviewer') && py.stdout.includes('"""') && py.stdout.includes('\\'), `toml round-trip wrong:\n${py.stdout}`);
    } else {
      console.log('     (python3 with tomllib not found; TOML round-trip skipped)');
    }
  });

  test('hand-edited TOML fails --check and is regenerated by the sync', () => {
    fs.appendFileSync(p('.codex/agents/reviewer.toml'), '# edited\n');
    assert(sync('--check').status === 1, 'check should fail');
    assert(sync().status === 0, 'sync failed');
    assert(sync('--check').status === 0, 'check should pass after sync');
  });

  test('hand-written TOML without source is kept with a warning', () => {
    write('.codex/agents/handmade.toml', 'name = "handmade"\ndescription = "x"\ndeveloper_instructions = "y"\n');
    const res = sync();
    assert(exists('.codex/agents/handmade.toml') && res.stderr.includes('hand-written'), res.stderr);
    fs.rmSync(p('.codex/agents/handmade.toml'));
  });

  test('subagent name that differs from the file name blocks the commit', () => {
    write('.agents/agents/wrong.md', agent('other'));
    git('add', '-A');
    const res = commit('wrong');
    assert(res.status !== 0 && res.stderr.includes('must equal the file name'), res.stderr);
    git('reset', '-q');
    fs.rmSync(p('.agents/agents/wrong.md'));
  });

  test('deleting a skill and a subagent removes their link and generated TOML', () => {
    git('rm', '-q', '-r', '.agents/skills/alpha', '.agents/agents/reviewer.md');
    const res = commit('delete');
    assert(res.status === 0, res.stderr);
    assert(!isLink('.claude/skills/alpha') && !isLink('.claude/agents/reviewer.md') && !exists('.codex/agents/reviewer.toml'), 'stale files left');
    assert(tracked('.claude/skills/alpha') === '' && tracked('.codex/agents/reviewer.toml') === '', 'deletion not committed');
  });

  test('skills in a subfolder block the commit unless listed in the ignore file', () => {
    write('client/.claude/skills/nested/SKILL.md', skill('nested'));
    git('add', '-A');
    const res = commit('nested');
    assert(res.status !== 0 && res.stderr.includes('client/.claude/skills/'), res.stderr);
    write('.agents/sync-skills-ignore', '# Deliberately kept for the client container\nclient/.claude/skills/\n');
    git('add', '-A');
    const ok = commit('nested allowed');
    assert(ok.status === 0, ok.stderr);
    git('rm', '-q', '-r', 'client', '.agents/sync-skills-ignore');
    assert(commit('remove nested').status === 0, 'cleanup commit failed');
  });

  test('.cursor/skills is reported as an unsupported location', () => {
    write('.cursor/skills/cur/SKILL.md', skill('cur'));
    const res = sync('--check');
    assert(res.status === 1 && res.stderr.includes('.cursor/skills/'), res.stderr);
    fs.rmSync(p('.cursor'), {recursive: true});
  });

  test('.claude/skills as one folder symlink is replaced without touching the originals', () => {
    fs.rmSync(p('.claude/skills'), {recursive: true});
    fs.symlinkSync('../.agents/skills', p('.claude/skills'));
    assert(sync('--check').status === 1, 'check should fail');
    const res = sync();
    assert(res.status === 0, res.stderr);
    assert(isRealDir('.claude/skills') && isLink('.claude/skills/beta'), 'not replaced');
    assert(exists('.agents/skills/beta/SKILL.md') && exists('.agents/skills/gamma/SKILL.md'), 'originals damaged');
  });

  test('symlink checked out as a plain file is reported', () => {
    fs.unlinkSync(p('.claude/skills/beta'));
    write('.claude/skills/beta', '../../.agents/skills/beta');
    const res = sync();
    assert(res.status === 1 && res.stderr.includes('core.symlinks'), res.stderr);
    fs.rmSync(p('.claude/skills/beta'));
    sync();
  });

  test('sync is idempotent', () => {
    sync();
    const res = sync();
    assert(res.status === 0 && res.stdout.includes('already in sync'), res.stdout + res.stderr);
  });

  test('pre-push passes unrelated pushes and blocks unsynced ones', () => {
    gitTry('add', '-A');
    commit('pending');
    assert(gitTry('push', '-q', 'origin', 'main').status === 0, 'synced push failed');
    write('notes.txt', 'x\n');
    git('add', '-A');
    commit('unrelated');
    assert(gitTry('push', '-q', 'origin', 'main').status === 0, 'unrelated push failed');
    write('.agents/skills/delta/SKILL.md', skill('delta'));
    git('add', '-A');
    git('commit', '-q', '--no-verify', '-m', 'unsynced');
    const res = gitTry('push', '-q', 'origin', 'main');
    assert(res.status !== 0 && res.stderr.includes('push stopped'), res.stderr);
    sync('--stage');
    commit('sync');
    git('checkout', '-q', '-b', 'feature');
    const branchPush = gitTry('push', '-q', 'origin', 'feature');
    assert(branchPush.status === 0, branchPush.stderr);
  });

  test('Git LFS repositories get LFS calls in .githooks', () => {
    const lfsRepo = path.join(tmp, 'lfs');
    fs.mkdirSync(lfsRepo);
    run('git', ['init', '-q', '-b', 'main'], {cwd: lfsRepo});
    fs.writeFileSync(path.join(lfsRepo, '.gitattributes'), '*.zip filter=lfs diff=lfs merge=lfs -text\n');
    run('git', ['add', '.gitattributes'], {cwd: lfsRepo});
    run('node', [path.join(SKILL_DIR, 'scripts', 'install.mjs'), '--ci', 'none'], {cwd: lfsRepo});
    for (const hook of ['post-checkout', 'post-commit', 'post-merge']) {
      const text = fs.readFileSync(path.join(lfsRepo, '.githooks', hook), 'utf8');
      assert(text.includes(`git lfs ${hook} "$@"`), `${hook} lacks the LFS call`);
    }
    assert(fs.readFileSync(path.join(lfsRepo, '.githooks', 'pre-push'), 'utf8').includes('git lfs pre-push'), 'pre-push lacks LFS');
    assert(!fs.existsSync(p('.githooks/post-commit')), 'LFS hooks installed in a repository without LFS');
  });

  test('final --check passes', () => {
    const res = sync('--check');
    assert(res.status === 0, res.stderr);
  });
} finally {
  if (KEEP) {
    console.log(`\nKept: ${tmp}`);
  } else {
    fs.rmSync(tmp, {recursive: true, force: true});
  }
}

console.log(`\n${passed} passed, ${failures} failed`);
process.exit(failures > 0 ? 1 : 0);
