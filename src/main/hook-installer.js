// AI-GENERATED: ~/.claude/settings.json에 펫 훅을 등록·해제한다. 다른 훅과 설정은 건드리지 않는다.
import {
  chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

export const HOOK_SCRIPT = 'pocketmon-hook.sh';

const HOOK_EVENTS = Object.freeze({
  SessionStart: 'sessionStart',
  PostToolUse: 'toolUse',
  UserPromptSubmit: 'busyStart',
  Stop: 'busyEnd',
});
// 예전 안내대로 직접 등록한 node 훅(.js)도 같은 훅으로 보고 교체한다. 둘 다 남으면 XP가 두 배가 된다.
const OWN_COMMAND = /pocketmon-hook\.(?:js|sh)\b/;

const isOwn = (hook) => OWN_COMMAND.test(String(hook?.command || ''));
const shellQuote = (value) => `'${value.replaceAll("'", "'\\''")}'`;

export function hooksInstalled(settings) {
  return Object.keys(HOOK_EVENTS).every((event) => (
    (settings.hooks?.[event] || []).some((group) => (group.hooks || []).some(isOwn))
  ));
}

export function withoutHooks(settings) {
  if (!settings.hooks) return settings;
  const hooks = {};
  for (const [event, groups] of Object.entries(settings.hooks)) {
    const kept = groups.flatMap((group) => {
      if (!(group.hooks || []).some(isOwn)) return [group];
      const others = group.hooks.filter((hook) => !isOwn(hook));
      return others.length ? [{ ...group, hooks: others }] : [];
    });
    if (kept.length) hooks[event] = kept;
  }
  const { hooks: _removed, ...rest } = settings;
  return Object.keys(hooks).length ? { ...rest, hooks } : rest;
}

export function withHooks(settings, scriptPath) {
  const clean = withoutHooks(settings);
  const hooks = { ...clean.hooks };
  for (const [event, kind] of Object.entries(HOOK_EVENTS)) {
    const command = `/bin/sh ${shellQuote(scriptPath)} ${kind}`;
    hooks[event] = [...(hooks[event] || []), { hooks: [{ type: 'command', command }] }];
  }
  return { ...clean, hooks };
}

function readSettings(file) {
  if (!existsSync(file)) return {};
  const settings = JSON.parse(readFileSync(file, 'utf8'));
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
    throw new Error('settings.json이 JSON 객체가 아닙니다');
  }
  return settings;
}

function writeSettings(file, settings) {
  mkdirSync(dirname(file), { recursive: true });
  // dotfiles 저장소로 연결된 심볼릭 링크를 일반 파일로 바꾸지 않도록 실제 파일을 교체한다.
  const target = existsSync(file) ? realpathSync(file) : file;
  const temp = `${target}.pocketmon-tmp`;
  writeFileSync(temp, `${JSON.stringify(settings, null, 2)}\n`);
  if (existsSync(target)) {
    chmodSync(temp, statSync(target).mode);
    copyFileSync(target, `${target}.pocketmon-backup`);
  }
  renameSync(temp, target);
}

export function createHookInstaller({ settingsFile, sourceScript, dataDir }) {
  const installedScript = join(dataDir, HOOK_SCRIPT);
  return {
    isInstalled() {
      try { return hooksInstalled(readSettings(settingsFile)); } catch { return false; }
    },
    // 앱 번들(asar) 안의 파일은 셸이 읽을 수 없어 데이터 폴더로 복사한다.
    install() {
      const settings = withHooks(readSettings(settingsFile), installedScript);
      mkdirSync(dataDir, { recursive: true });
      writeFileSync(installedScript, readFileSync(sourceScript));
      writeSettings(settingsFile, settings);
    },
    uninstall() {
      writeSettings(settingsFile, withoutHooks(readSettings(settingsFile)));
    },
  };
}
