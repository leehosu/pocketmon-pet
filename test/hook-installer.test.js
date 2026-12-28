import { execFileSync } from 'node:child_process';
import {
  existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { createHookInstaller } from '../src/main/hook-installer.js';

const EVENTS = ['SessionStart', 'PostToolUse', 'UserPromptSubmit', 'Stop'];
let home;
let settingsFile;
let installer;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "pkmn hook's "));
  mkdirSync(join(home, '.claude'));
  settingsFile = join(home, '.claude', 'settings.json');
  installer = createHookInstaller({
    settingsFile, sourceScript: resolve('hook/pocketmon-hook.sh'), dataDir: join(home, '.pocketmon'),
  });
});
const read = () => JSON.parse(readFileSync(settingsFile, 'utf8'));
const write = (value) => writeFileSync(settingsFile, JSON.stringify(value));

describe('hook installer', () => {
  it('creates settings that actually log every event through the shell', () => {
    installer.install();
    expect(installer.isInstalled()).toBe(true);
    for (const event of EVENTS) {
      const { command } = read().hooks[event][0].hooks[0];
      execFileSync('/bin/sh', ['-c', command], { input: '{"hook_event_name":"x"}', env: { ...process.env, HOME: home } });
    }
    const events = readFileSync(join(home, '.pocketmon', 'events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
    expect(events.map(({ kind }) => kind)).toEqual(['sessionStart', 'toolUse', 'busyStart', 'busyEnd']);
    expect(new Set(events.map(({ id }) => id)).size).toBe(4);
    expect(Math.abs(events[0].ts - Date.now())).toBeLessThan(5000);
  });

  it('keeps other hooks and settings, and restores them exactly on uninstall', () => {
    const original = {
      model: 'opus',
      hooks: {
        PostToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'lint' }] }],
        PreToolUse: [{ hooks: [{ type: 'command', command: 'guard' }] }],
      },
    };
    write(original);
    installer.install();
    expect(read().hooks.PostToolUse).toHaveLength(2);
    installer.uninstall();
    expect(read()).toEqual(original);
    expect(installer.isInstalled()).toBe(false);
  });

  it('replaces a manually registered node hook instead of doubling XP', () => {
    const manual = { type: 'command', command: 'node /repo/hook/pocketmon-hook.js' };
    write({ hooks: { PostToolUse: [{ hooks: [manual, { type: 'command', command: 'other' }] }] } });
    installer.install();
    installer.install();
    const commands = read().hooks.PostToolUse.flatMap(({ hooks }) => hooks.map(({ command }) => command));
    expect(commands.filter((command) => command.includes('pocketmon-hook'))).toHaveLength(1);
    expect(commands).toContain('other');
  });

  it('refuses to touch settings it cannot parse', () => {
    writeFileSync(settingsFile, '{broken');
    expect(() => installer.install()).toThrow();
    expect(readFileSync(settingsFile, 'utf8')).toBe('{broken');
  });

  it('writes through a symlink and preserves the file mode', () => {
    const real = join(home, 'dotfiles.json');
    writeFileSync(real, '{}', { mode: 0o600 });
    symlinkSync(real, settingsFile);
    installer.install();
    expect(lstatSync(settingsFile).isSymbolicLink()).toBe(true);
    expect(statSync(real).mode & 0o777).toBe(0o600);
    expect(existsSync(`${real}.pocketmon-backup`)).toBe(true);
  });
});
