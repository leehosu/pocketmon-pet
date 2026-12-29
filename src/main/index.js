import { app, BrowserWindow, Tray, Menu, screen, nativeImage, ipcMain, dialog } from 'electron';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  existsSync, statSync, openSync, readSync, closeSync, readdirSync, readFileSync,
  writeFileSync, mkdirSync, createWriteStream, renameSync, unlinkSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { randomUUID } from 'node:crypto';
import https from 'node:https';

import { dataDir, EVENTS_FILE } from '../core/paths.js';
import { compactEventsFile } from '../core/events-log.js';
import { loadState, saveState, rollStarter } from '../core/store.js';
import { getSpeciesByKey, canEvolve } from '../core/roster.js';
import { parseSessionLines, parseCodexLines, sessionScanFloor } from '../core/session-parser.js';
import { tick } from './orchestrator.js';
import { SPRITE_DIR, parseSpriteFileName } from '../core/sprite-files.js';
import {
  dexLine, spriteUrl, backSpriteUrl, cryUrl, pokemonUrl, moveUrl, moveValueForVersion,
} from '../core/pokeapi.js';
import {
  GEN2_EFFECTS, gen2BattleEffectForMove, gen2SkillsForStage, partnerBattleMoves,
} from '../core/gsc-moves.js';
import {
  BATTLE_ACTION_MS, BATTLE_DETAIL_MS, TRAINER_WIN_LINE_MS, battleEventSchedule, battleTimelineDuration,
} from '../core/battle-timeline.js';
import { applyBattleExperience, localDateKey, partnerWildExperience } from '../core/xp-engine.js';
import {
  createBattleProfile,
  ensureBattleProfile,
  recordBattleLoss,
  recordBattleVictory,
  wildBattleExperience,
} from '../core/gen2-profile.js';
import { advanceGen2Opponent, createGen2Battle, resolveGen2Action } from '../core/gen2-battle.js';
import {
  canScheduleEncounter,
  nextEncounterDelayMs,
  wildAppearanceDurationMs,
} from '../core/encounter-scheduler.js';
import { chooseWildEncounter } from '../core/wild-catalog.js';
import { cachePokemonSprites, cachedPokemonSprite, prepareWildPokemon } from './wild-service.js';
import { createSessionScanner } from './session-scanner.js';
import { HOOK_SCRIPT, createHookInstaller } from './hook-installer.js';
import { createCollectionWindow } from './collection-window.js';
import { battleActionError } from '../core/battle-actions.js';
import {
  addCaughtPokemon, awardExperience, changeItem, isStorageFull, levelForExperience, moveSlug, movesForLevel,
  partyPokemon, recordSeen, recordWildAppearance, speciesName,
} from '../core/collection.js';
import { getGen2MoveById } from '../core/gen2-data.js';
import { battleWindowBounds } from '../core/battle-window-bounds.js';
import { SKILL_AIM_MS, isSelfSkill, skillAim } from '../core/skill-aim.js';
import { gymLeaderWindowBounds } from '../core/gym-leader-window-bounds.js';
import {
  CHALLENGES,
  TRAINER_APPEARANCE_MS,
  TRAINER_LOSS_RETRY_MS,
  TRAINER_RETRY_MS,
  readyChallenge,
  recordChallengeVictory,
  trainerAppearanceDelayMs,
  trainerBattleExperience,
} from '../core/league.js';
import {
  CHRIS_BACK_SPRITE_DATA_URL,
  ROCKET_GRUNT_F_SPRITE_DATA_URL,
  ROCKET_GRUNT_M_SPRITE_DATA_URL,
} from '../renderer/trainer-sprites.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

const TICK_MS = 4000;
const WINDOW_SIZE = 96; // 스프라이트 캔버스(가로=세로)
// 호버 시 뜨는 XP 바·상태 텍스트를 포켓몬 아래에 두기 위한 여유 높이.
// 창은 투명이라 평상시엔 빈 공간이 보이지 않는다.
const HUD_HEIGHT = 28;
const WINDOW_HEIGHT = WINDOW_SIZE + HUD_HEIGHT;
// 더블클릭 상세 패널(상태 + 기술 버튼)을 담기 위해 창을 잠깐 확장할 크기(닫으면 WINDOW_SIZE로 원복).
const DETAIL_WIDTH = 210;
const DETAIL_HEIGHT = 388;
// 기술 이펙트 오버레이 자동 종료 시간.
const EFFECT_DURATION_MS = 2800;
const POKEGOLD_EFFECT_DURATION_MS = 4300;
const RESULT_HOLD_MS = 3000;
const WILD_WINDOW_WIDTH = 144;
const WILD_WINDOW_HEIGHT = 144;
const GYM_LEADER_WINDOW_WIDTH = 290;
const GYM_LEADER_WINDOW_HEIGHT = 170;
// AI-GENERATED: 작업 화면을 가리지 않는 단일 플로팅 배틀 스테이지 크기.
const BATTLE_WINDOW_WIDTH = 500;
const BATTLE_WINDOW_HEIGHT = 452;
const EFFECT_TYPES = [
  'leaf', 'leaf_swirl',
  'fire', 'fire_breath',
  'water', 'water_bubbles',
  'electric', 'electric_bolts',
  'hatch',  // 부화 연출(화면 전체)
  'evolve', // 진화 연출(화면 전체)
  'fire_kanji', // 불대문자: 큰 대(大) 글자를 불로 (公용 한자 + 오리지널 애니)
  // 개념 기반 오리지널 스타일(타입 색으로 tint) — 기술마다 달라 보이게
  'grass_beam', 'fire_beam', 'water_beam', 'electric_beam',
  'grass_impact', 'fire_impact', 'water_impact', 'electric_impact',
  ...GEN2_EFFECTS,
];
const SPECIES_KEYS = ['grass', 'fire', 'water', 'electric'];
const DRIFT_STEP_BUSY = 6; // 프롬프트 처리중(달리기) — 크게 움직임
const DRIFT_STEP_IDLE = 1; // 평상시 — 가끔 조금만 움직임
const IDLE_MOVE_CHANCE = 0.15;
// 첫 실행 시 과거 세션 로그를 소급해 XP로 주지 않는다(0 = 앱을 켠 이후 활동만 인정).
// 알을 "키우는" 연출이 성립하려면 설치 순간 XP가 들어오면 안 된다 — 소급이 살아 있으면
// 부화 문턱(XP_RULES.hatchXp)을 아무리 올려도 하루치가 통째로 들어와 그냥 넘어간다.
const FIRST_RUN_SESSION_WINDOW_MS = 0;
// 앱을 켠 시각 기준으로 한 번만 계산한다(매 tick 재계산하면 floor가 현재로 계속 밀려
// 어떤 이벤트도 잡히지 않는다 — sessionScanFloor 주석 참고).
const FIRST_RUN_FLOOR = Date.now() - FIRST_RUN_SESSION_WINDOW_MS;
const OFFSET_FILE = 'offset';

// 16x16 포켓볼 스타일 트레이 아이콘(외부 에셋 없이 인라인 PNG로 제공).
const TRAY_ICON_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAS0lEQVR4nGNgoDYQERH5jw8TrfmZjQ0KJmgILo24' +
  'DCJLM05DCPmbYHhQxYCvX7+ShAehAaQYgjMQyTaAFEOISo3YDCIrP5CcmcgBACPIn+yKwOQDAAAAAElFTkSuQmCC';

// 수동 드래그와 자동 드리프트가 창을 동시에 잡아당겨 싸우지 않도록,
// 마지막 수동 이동 후 이 시간 동안은 auto-drift를 건너뛴다.
const MANUAL_MOVE_COOLDOWN_MS = 1500;

let mainWindow = null;
let effectWin = null;
let wildWindow = null;
let gymLeaderWindow = null;
let battleWindow = null;
let tray = null;
let intervalId = null;
let driftDir = 1;
let state = null;
let lastManualMoveAt = 0;
let lastCrySig = null; // 렌더러에 마지막으로 보낸 울음소리(종_단계) 시그니처
let lastMovesSig = null; // 렌더러에 마지막으로 보낸 기술목록(종) 시그니처
let nextEncounterAt = 0;
let currentEncounter = null;
let currentGymEncounter = null;
let currentBattle = null;
let encounterPreparing = false;
let gymLeaderPreparing = false;
let encounterExpiryTimer = null;
let gymLeaderExpiryTimer = null;
let nextGymLeaderAt = 0;
let lastTrainerCallError = null;
let trainerBlockedUntil = 0; // 패배 후 다시 부를 수 있는 시각
let battleTurnTimer = null;
let battleEffectTimers = [];
const pendingSpriteLines = new Set();

const HOOK_SETTINGS_FILE = join(homedir(), '.claude', 'settings.json');
const hookInstaller = createHookInstaller({
  settingsFile: HOOK_SETTINGS_FILE,
  sourceScript: join(__dirname, '../../hook', HOOK_SCRIPT),
  dataDir: dataDir(),
});
const collectionWindow = createCollectionWindow({
  getState: () => state,
  updateCollection,
  partnerSprite: spriteDataUrl,
  trainerCallError,
  callTrainer,
});

// ---- readEvents(): hook이 append하는 서명된 events.jsonl을 증분 읽기 + 검증 ----
// 서명(sig)이 없거나 위조된 이벤트는 조용히 버린다(치팅 방지) — 앱이 XP의 유일한 권위.
// 오프셋은 별도 파일(~/.pocketmon/offset)에 영속한다 — in-memory면 재시작마다
// events.jsonl 전체를 재replay해 stale busy가 되살아나고 파일이 무한 성장한다.
let eventsOffset = 0;

function offsetPath() { return join(dataDir(), OFFSET_FILE); }

function loadOffset() {
  const file = offsetPath();
  if (!existsSync(file)) return 0;
  try {
    const n = parseInt(readFileSync(file, 'utf8').trim(), 10);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  } catch { return 0; }
}

function saveOffset(n) {
  try {
    mkdirSync(dataDir(), { recursive: true });
    writeFileSync(offsetPath(), String(n));
  } catch { /* 오프셋 영속 실패는 다음 tick에 재시도 — 치명적 아님 */ }
}

function compactEvents(file) {
  const next = compactEventsFile(file, eventsOffset);
  if (next === eventsOffset) return;
  eventsOffset = next;
  saveOffset(next);
}

function readEvents() {
  const file = join(dataDir(), EVENTS_FILE);
  if (!existsSync(file)) return [];
  let stat;
  try { stat = statSync(file); } catch { return []; }
  if (stat.size < eventsOffset) { eventsOffset = 0; saveOffset(0); } // 회전/축소 → 처음부터
  if (stat.size <= eventsOffset) return [];

  const length = stat.size - eventsOffset;
  const buf = Buffer.alloc(length);
  const fd = openSync(file, 'r');
  try {
    readSync(fd, buf, 0, length, eventsOffset);
  } finally {
    closeSync(fd);
  }
  const chunk = buf.toString('utf8');
  const lastNewline = chunk.lastIndexOf('\n');
  if (lastNewline === -1) return []; // 아직 완결된 줄이 없음 — 다음 tick에 재시도
  const complete = chunk.slice(0, lastNewline);
  eventsOffset += Buffer.byteLength(chunk.slice(0, lastNewline + 1), 'utf8');
  saveOffset(eventsOffset); // 소비한 라인 지점을 영속 → 재시작 후엔 새 이벤트만 읽는다

  const out = [];
  for (const line of complete.split('\n')) {
    if (!line) continue;
    let obj;
    try { obj = JSON.parse(line); } catch { continue; }
    if (!obj || typeof obj !== 'object') continue;
    const { id, kind, ts } = obj;
    if (!id || !kind) continue; // 필수 필드 없으면 스킵(개인용 — 서명 검증 없음)
    out.push({ id, kind, ts });
  }
  compactEvents(file); // 소비분이 쌓였으면 앞부분을 잘라 파일 무한 증가를 막는다
  return out;
}

// 권위 토큰 소스: Claude Code(~/.claude/projects) + Codex(~/.codex/sessions) 세션 로그.
// 두 소스의 ts는 모두 ISO(Date.parse)라 lastSessionTs 커서·일일 상한을 그대로 공유한다.
const scanSessions = createSessionScanner([
  { dir: join(homedir(), '.claude', 'projects'), parse: parseSessionLines },
  { dir: join(homedir(), '.codex', 'sessions'), parse: parseCodexLines },
]);

function readSessionEvents(sinceTs) {
  return scanSessions(sessionScanFloor(sinceTs, FIRST_RUN_FLOOR));
}

// ---- 창 드리프트: busy(달리기)면 크게, idle이면 가끔 조금 이동, 화면 경계에서 반전 ----
function driftWindow(activity) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  // 사용자가 방금 수동으로 창을 옮겼다면 잠깐 자동 이동을 멈춘다(충돌 방지).
  if (Date.now() - lastManualMoveAt < MANUAL_MOVE_COOLDOWN_MS) return;
  let step = 0;
  if (activity.busy) step = DRIFT_STEP_BUSY;
  else if (Math.random() < IDLE_MOVE_CHANCE) step = DRIFT_STEP_IDLE;
  if (step === 0) return;

  const display = screen.getDisplayMatching(mainWindow.getBounds());
  const { x: areaX, y: areaY, width: areaW, height: areaH } = display.workArea;
  const bounds = mainWindow.getBounds();
  const minX = areaX;
  const maxX = areaX + areaW - bounds.width;
  const minY = areaY;
  const maxY = areaY + areaH - bounds.height;

  let nextX = bounds.x + step * driftDir;
  if (nextX <= minX) { nextX = minX; driftDir = 1; }
  else if (nextX >= maxX) { nextX = maxX; driftDir = -1; }
  const nextY = Math.min(Math.max(bounds.y, minY), maxY);

  mainWindow.setBounds({ x: nextX, y: nextY, width: bounds.width, height: bounds.height });
}

// ---- 다운로드 스프라이트: 앱 전용 캐시 폴더(~/.pocketmon/dex/)의 PNG → data URL 맵 ----
// 사용자가 임의 PNG를 넣어 교체하는 커스텀 기능은 없다. 앱이 PokéAPI에서 받아
// 이 폴더에 저장한 <species>_<stage>.png 만 로드한다.
// 폴더 전체를 매 tick 재전송하면 대용량 IPC가 되므로, 파일목록+mtime+size로
// 만든 시그니처가 바뀔 때만(=최초 1회 포함, 다운로드 완료 반영 포함) 재로드해 payload에 싣는다.
let customSpritesSignature = null;

// 기술 이펙트: 투명·클릭통과 오버레이 창에서 재생한다.
// 일반 기술은 디스플레이 전체, 배틀 기술은 컴팩트 배틀 창 영역만 사용한다.
function playSkillEffect(effect, opts, targetBounds, leadMs = 0) {
  if (!EFFECT_TYPES.includes(effect)) return null;
  // 이전 이펙트가 남아 있으면 먼저 정리(중첩 방지).
  if (effectWin && !effectWin.isDestroyed()) { effectWin.close(); }
  effectWin = null;

  const disp = mainWindow && !mainWindow.isDestroyed()
    ? screen.getDisplayMatching(mainWindow.getBounds())
    : screen.getPrimaryDisplay();
  const b = targetBounds || disp.bounds;

  const win = new BrowserWindow({
    x: b.x, y: b.y, width: b.width, height: b.height,
    transparent: true, backgroundColor: '#00000000', frame: false, hasShadow: false,
    resizable: false, movable: false, minimizable: false, maximizable: false,
    focusable: false, skipTaskbar: true, enableLargerThanScreen: true,
    webPreferences: { preload: join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false },
  });
  effectWin = win;
  win.setBackgroundColor('#00000000');
  win.setIgnoreMouseEvents(true, { forward: true }); // 클릭이 데스크톱으로 통과
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.loadFile(join(__dirname, '../renderer/effect-overlay.html'), { query: { effect, ...(opts || {}) } });

  const duration = effect.startsWith('gsc_') ? POKEGOLD_EFFECT_DURATION_MS : EFFECT_DURATION_MS;
  setTimeout(() => {
    if (win && !win.isDestroyed()) win.close();
    if (effectWin === win) effectWin = null;
  }, leadMs + duration);
  return win;
}

const AIM_TICK_MS = 16;
const AIM_LOAD_MARGIN_MS = 1000; // 창이 뜨는 시간만큼 이펙트 끝이 잘리지 않게 여유를 둔다.

// 상세 패널에서 고른 기술: 1초 동안 마우스를 따라 조준한 뒤 펫 자리에서 그곳으로 쏜다.
function playAimedSkill(effect) {
  if (!GEN2_EFFECTS.has(effect) || !mainWindow || mainWindow.isDestroyed()) return;
  const win = playSkillEffect(effect, { layout: 'aimed', aimMs: SKILL_AIM_MS }, null, SKILL_AIM_MS + AIM_LOAD_MARGIN_MS);
  const self = isSelfSkill(effect);
  const send = (fire) => {
    const [x, y] = mainWindow.getPosition();
    const pet = { x: x + WINDOW_SIZE / 2, y: y + WINDOW_SIZE / 2 };
    // 메뉴바 때문에 창이 요청한 자리와 다르게 놓일 수 있어 실제 위치로 계산한다.
    const { user, target } = skillAim(pet, screen.getCursorScreenPoint(), win.getContentBounds());
    win.webContents.send('skill-aim', { user, target: self ? null : target, fire });
    if (fire) mainWindow.webContents.send('skill-fire', { effect, mirror: !self && target.x < user.x });
  };
  win.webContents.once('did-finish-load', () => {
    if (self) { send(true); return; }
    const fireAt = Date.now() + SKILL_AIM_MS;
    const timer = setInterval(() => {
      if (win.isDestroyed() || mainWindow.isDestroyed()) { clearInterval(timer); return; }
      const fire = Date.now() >= fireAt;
      if (fire) clearInterval(timer);
      send(fire);
    }, AIM_TICK_MS);
  });
}

function spritesDirPath() { return join(dataDir(), SPRITE_DIR); }

// 스프라이트 PNG를 data URL로 읽음(없으면 null). 진화 연출에 이전/다음 폼 이미지를 넘길 때 사용.
function spriteDataUrl(species, stage) {
  try {
    const p = join(spritesDirPath(), `${species}_${stage}.png`);
    if (!existsSync(p)) return null;
    return 'data:image/png;base64,' + readFileSync(p).toString('base64');
  } catch { return null; }
}

function backSpriteDataUrl(species, stage) {
  try {
    const p = join(spritesDirPath(), `${species}_${stage}_back.png`);
    if (!existsSync(p)) return null;
    return 'data:image/png;base64,' + readFileSync(p).toString('base64');
  } catch { return null; }
}

// 공개 URL을 파일로 다운로드(리다이렉트 추적, tmp→rename). 실패는 콜백으로 전달.
function downloadTo(url, dest, cb, redirects) {
  redirects = redirects || 0;
  const req = https.get(url, (res) => {
    const code = res.statusCode;
    if ([301, 302, 307, 308].includes(code) && res.headers.location && redirects < 5) {
      res.resume();
      downloadTo(res.headers.location, dest, cb, redirects + 1);
      return;
    }
    if (code !== 200) { res.resume(); cb(new Error('HTTP ' + code)); return; }
    const tmp = dest + '.download';
    const ws = createWriteStream(tmp);
    res.pipe(ws);
    ws.on('finish', () => ws.close(() => {
      try { renameSync(tmp, dest); } catch (e) { cb(e); return; }
      cb(null);
    }));
    ws.on('error', (e) => { try { unlinkSync(tmp); } catch { /* ignore */ } cb(e); });
  });
  req.on('error', cb);
  req.setTimeout(10000, () => req.destroy(new Error('timeout')));
}

// 현재 종의 진화 라인 골드판 정면·후면 스프라이트를 공개 PokéAPI에서 런타임 다운로드해
// ~/.pocketmon/dex/에 캐시(앱에 번들하지 않음). 이미 있으면 건너뛴다.
// 실패/오프라인은 조용히 무시 — 기존 코드 도트로 폴백. 다운로드 성공 시 다음 tick의
// 스프라이트 폴더 서명 갱신이 자동으로 렌더러에 반영한다.
function fetchSpeciesSprites(key) {
  const line = dexLine(key);
  if (!line.length || pendingSpriteLines.has(key)) return;
  const dir = spritesDirPath();
  const cdir = criesDirPath();
  try { mkdirSync(dir, { recursive: true }); mkdirSync(cdir, { recursive: true }); } catch { return; }
  const marker = join(dir, `.pokeapi-gold-${key}-v2`);
  const refreshGoldSprites = !existsSync(marker);
  let pending = 0;
  let failed = false;
  pendingSpriteLines.add(key);
  const done = (error) => {
    failed ||= Boolean(error);
    pending -= 1;
    if (pending > 0) return;
    if (!failed) {
      try { writeFileSync(marker, 'PokeAPI generation-ii/gold'); } catch { /* 다음 실행에 재시도 */ }
    }
    pendingSpriteLines.delete(key);
  };
  line.forEach((dexId, stage) => {
    const png = join(dir, `${key}_${stage}.png`);
    if (refreshGoldSprites || !existsSync(png)) {
      pending += 1;
      downloadTo(spriteUrl(dexId), png, done);
    }
    const backPng = join(dir, `${key}_${stage}_back.png`);
    if (refreshGoldSprites || !existsSync(backPng)) {
      pending += 1;
      downloadTo(backSpriteUrl(dexId), backPng, done);
    }
    // 울음소리(.ogg)도 같은 방식으로 런타임 캐시.
    const ogg = join(cdir, `${key}_${stage}.ogg`);
    if (!existsSync(ogg)) downloadTo(cryUrl(dexId), ogg, () => {});
  });
  if (pending === 0) pendingSpriteLines.delete(key);
}

function criesDirPath() { return join(dataDir(), 'cries'); }
function movesDirPath() { return join(dataDir(), 'moves'); }

const prettify = (slug) => slug.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

function gen2DisplayMoves(species, stage = 0) {
  return gen2SkillsForStage(species, stage).map(({ slug, name, effect }) => ({
    slug, name, effect, source: 'builtin',
  }));
}

function usesOnlyGen2Effects(moves) {
  return Array.isArray(moves) && moves.length > 0 && moves.every((m) => GEN2_EFFECTS.has(m.effect));
}

function sameMoves(a, b) {
  return Array.isArray(a) && Array.isArray(b) && a.length === b.length
    && a.every((m, i) => m.slug === b[i].slug && m.name === b[i].name && m.effect === b[i].effect);
}

const GEN2_PHYSICAL_TYPES = new Set(['normal', 'fighting', 'flying', 'poison', 'ground', 'rock', 'bug', 'ghost', 'steel']);

function goldSilverDamageClass(type, currentDamageClass) {
  if (currentDamageClass === 'status') return 'status';
  return GEN2_PHYSICAL_TYPES.has(type) ? 'physical' : 'special';
}

function hasGoldSilverMetadata(moves) {
  return Array.isArray(moves) && moves.every((move) => (
    move.source === 'pokeapi:gold-silver'
    && move.meta
    && move.meta.schema === 2
    && move.meta.type
    && move.meta.learnMethod
  ));
}

// PokéAPI의 gold-silver 버전 그룹에서 습득 가능 여부와 기술 메타데이터를 확인해 캐시한다.
async function fetchMoves(species, stage) {
  let file = null;
  let expected = [];
  try {
    const line = dexLine(species);
    if (!line.length || line[stage] == null) return;
    file = join(movesDirPath(), `${species}_${stage}.json`);
    expected = gen2DisplayMoves(species, stage);
    if (existsSync(file)) {
      try {
        const cached = JSON.parse(readFileSync(file, 'utf8'));
        if (usesOnlyGen2Effects(cached) && sameMoves(cached, expected) && hasGoldSilverMetadata(cached)) return;
      } catch { /* 오래되거나 손상된 캐시는 API 데이터로 갱신 */ }
    }
    const pokemonResponse = await fetch(pokemonUrl(line[stage]));
    if (!pokemonResponse.ok) throw new Error(`PokéAPI pokemon ${pokemonResponse.status}`);
    const pk = await pokemonResponse.json();
    const out = await Promise.all(expected.map(async (move) => {
      const learned = (pk.moves || []).find((entry) => entry.move.name === move.slug);
      const details = (learned?.version_group_details || [])
        .filter((entry) => entry.version_group.name === 'gold-silver');
      if (!details.length) throw new Error(`${move.slug} is not learnable in gold-silver`);
      const moveResponse = await fetch(moveUrl(move.slug));
      if (!moveResponse.ok) throw new Error(`PokéAPI move ${moveResponse.status}`);
      const mv = await moveResponse.json();
      const ko = (mv.names || []).find((entry) => entry.language?.name === 'ko');
      const type = moveValueForVersion(mv, 'type')?.name || mv.type?.name || null;
      const flavor = (mv.flavor_text_entries || []).find((entry) => (
        entry.version_group?.name === 'gold-silver' && entry.language?.name === 'en'
      ));
      const effectEntry = (mv.effect_entries || []).find((entry) => entry.language?.name === 'en');
      const machine = (mv.machines || []).find((entry) => entry.version_group?.name === 'gold-silver');
      const learnMethods = details.map((entry) => ({
        method: entry.move_learn_method.name,
        level: entry.level_learned_at,
      }));
      return {
        ...move,
        name: ko?.name || move.name || prettify(move.slug),
        source: 'pokeapi:gold-silver',
        meta: {
          schema: 2,
          id: mv.id,
          type,
          damageClass: goldSilverDamageClass(type, mv.damage_class?.name),
          currentDamageClass: mv.damage_class?.name || null,
          power: moveValueForVersion(mv, 'power'),
          accuracy: moveValueForVersion(mv, 'accuracy'),
          pp: moveValueForVersion(mv, 'pp'),
          priority: mv.priority,
          target: mv.target?.name || null,
          generation: mv.generation?.name || null,
          learnMethod: learnMethods[0].method,
          levelLearnedAt: learnMethods[0].level,
          learnMethods,
          machineUrl: machine?.machine?.url || null,
          ailment: mv.meta?.ailment?.name || 'none',
          category: mv.meta?.category?.name || null,
          effectChance: moveValueForVersion(mv, 'effect_chance'),
          ailmentChance: mv.meta?.ailment_chance ?? 0,
          flinchChance: mv.meta?.flinch_chance ?? 0,
          statChance: mv.meta?.stat_chance ?? 0,
          criticalRate: mv.meta?.crit_rate ?? 0,
          drain: mv.meta?.drain ?? 0,
          healing: mv.meta?.healing ?? 0,
          minHits: mv.meta?.min_hits ?? null,
          maxHits: mv.meta?.max_hits ?? null,
          minTurns: mv.meta?.min_turns ?? null,
          maxTurns: mv.meta?.max_turns ?? null,
          statChanges: (mv.stat_changes || []).map((entry) => ({
            stat: entry.stat.name,
            change: entry.change,
          })),
          goldSilverFlavorText: flavor?.flavor_text?.replace(/\s+/g, ' ').trim() || null,
          shortEffect: effectEntry?.short_effect?.replace(/\$effect_chance/g, String(moveValueForVersion(mv, 'effect_chance') ?? '')) || null,
        },
      };
    }));
    if (out.length === expected.length) {
      mkdirSync(movesDirPath(), { recursive: true });
      writeFileSync(file, JSON.stringify(out));
      lastMovesSig = null;
    }
  } catch {
    if (file && expected.length) {
      try {
        mkdirSync(movesDirPath(), { recursive: true });
        writeFileSync(file, JSON.stringify(expected));
        lastMovesSig = null;
      } catch { /* 렌더러의 내장 기술표로 폴백 */ }
    }
  }
}

// 진화 라인 전체(3단계) 기술을 미리 받아둔다 → 진화 순간 바로 교체 가능.
function fetchMovesLine(species) { for (let s = 0; s < 3; s++) fetchMoves(species, s); }

function fetchPokeApiRoster() {
  for (const species of SPECIES_KEYS) {
    fetchSpeciesSprites(species);
    fetchMovesLine(species);
  }
}

// 종/단계가 바뀌었고 그 단계 무브 캐시가 준비되면 payload에 moves를 전달(매 tick 방지).
function attachMoves(payload) {
  if (!state || !state.hatched || !state.species) return;
  const sig = `${state.species}_${state.stage || 0}`;
  if (sig === lastMovesSig) return;
  try {
    const file = join(movesDirPath(), `${state.species}_${state.stage || 0}.json`);
    if (!existsSync(file)) {
      payload.moves = gen2DisplayMoves(state.species, state.stage || 0);
      lastMovesSig = sig;
      return;
    }
    let moves = JSON.parse(readFileSync(file, 'utf8'));
    if (!usesOnlyGen2Effects(moves)) {
      moves = gen2DisplayMoves(state.species, state.stage || 0);
      writeFileSync(file, JSON.stringify(moves));
    } else {
      const expected = gen2DisplayMoves(state.species, state.stage || 0);
      if (expected.length && !sameMoves(moves, expected)) {
        moves = expected;
        writeFileSync(file, JSON.stringify(moves));
      }
    }
    payload.moves = moves;
    lastMovesSig = sig;
  } catch { /* ignore */ }
}

// 현재(부화 후) 종·단계의 울음소리를 data URL로 읽음(없으면 null).
function cryDataUrl(species, stage) {
  try {
    const p = join(criesDirPath(), `${species}_${stage}.ogg`);
    if (!existsSync(p)) return null;
    return 'data:audio/ogg;base64,' + readFileSync(p).toString('base64');
  } catch { return null; }
}

// 종/단계가 바뀌었고 파일이 준비됐을 때만 payload에 cry(data URL)를 실어 렌더러에 전달
// (매 tick 재전송 방지). lastCrySig로 게이트.
function attachCry(payload) {
  if (!state || !state.hatched || !state.species) return;
  const sig = `${state.species}_${state.stage || 0}`;
  if (sig === lastCrySig) return;
  const url = cryDataUrl(state.species, state.stage || 0);
  if (!url) return; // 아직 다운로드 전 → 다음 tick에
  payload.cry = url;
  lastCrySig = sig;
}

function computeSpritesSignature(dir) {
  let entries;
  try { entries = readdirSync(dir); } catch { return ''; }
  const parts = [];
  for (const name of [...entries].sort()) {
    try {
      const st = statSync(join(dir, name));
      parts.push(`${name}:${st.mtimeMs}:${st.size}`);
    } catch { /* 스캔 중 사라진 파일 — 스킵 */ }
  }
  return parts.join('|');
}

function loadCustomSprites(dir) {
  let entries;
  try { entries = readdirSync(dir); } catch { return {}; }
  const map = {};
  for (const name of entries) {
    const parsed = parseSpriteFileName(name);
    if (!parsed) continue; // 파일명 규칙 안 맞으면 무시(디렉토리/기타 파일 포함)
    try {
      const buf = readFileSync(join(dir, name));
      map[parsed.key] = `data:image/png;base64,${buf.toString('base64')}`;
    } catch {
      // 개별 파일 읽기 실패는 스킵 — 앱 크래시 금지
    }
  }
  return map;
}

// 폴더가 최초 스캔이거나 변경됐을 때만 새 맵을 반환, 아니면 null(재전송 생략).
function refreshCustomSpritesIfChanged() {
  const dir = spritesDirPath();
  const sig = computeSpritesSignature(dir);
  if (sig === customSpritesSignature) return null; // 변경 없음 — 재전송 생략
  customSpritesSignature = sig;
  return loadCustomSprites(dir);
}

// ---- AI-GENERATED: 조건 달성 시 펫 옆에 직접 등장하는 관장·로켓단·사천왕 ----
function trainerSprite({ sprite, gender }) {
  return sprite || (gender === 'f' ? ROCKET_GRUNT_F_SPRITE_DATA_URL : ROCKET_GRUNT_M_SPRITE_DATA_URL);
}

function scheduleNextGymLeader(now = Date.now(), delay = trainerAppearanceDelayMs(Math.random)) {
  nextGymLeaderAt = readyChallenge(state) ? now + Math.max(0, delay) : 0;
}

function clearGymLeaderExpiry() {
  if (gymLeaderExpiryTimer) clearTimeout(gymLeaderExpiryTimer);
  gymLeaderExpiryTimer = null;
}

function closeGymLeaderWindow() {
  clearGymLeaderExpiry();
  const win = gymLeaderWindow;
  gymLeaderWindow = null;
  if (win && !win.isDestroyed()) win.close();
}

function finishUnclaimedGymLeader() {
  closeGymLeaderWindow();
  currentGymEncounter = null;
  scheduleNextGymLeader(Date.now(), TRAINER_RETRY_MS);
}

function sendGymLeaderState() {
  if (!gymLeaderWindow || gymLeaderWindow.isDestroyed() || !currentGymEncounter) return;
  const challenge = currentGymEncounter.challenge;
  gymLeaderWindow.webContents.send('gym-leader-state', {
    id: currentGymEncounter.id,
    trainerName: challenge.name,
    role: challenge.role,
    line: challenge.line,
    action: challenge.action,
    sprite: trainerSprite(challenge),
    expiresAt: currentGymEncounter.expiresAt,
    busy: gymLeaderPreparing,
    error: currentGymEncounter.error || null,
  });
}

function createGymLeaderWindow(encounter) {
  const display = mainWindow && !mainWindow.isDestroyed()
    ? screen.getDisplayMatching(mainWindow.getBounds())
    : screen.getPrimaryDisplay();
  const petBounds = mainWindow && !mainWindow.isDestroyed()
    ? mainWindow.getBounds()
    : { x: display.workArea.x, y: display.workArea.y, width: WINDOW_SIZE, height: WINDOW_HEIGHT };
  const bounds = gymLeaderWindowBounds(display.workArea, petBounds, {
    width: GYM_LEADER_WINDOW_WIDTH,
    height: GYM_LEADER_WINDOW_HEIGHT,
  });
  const win = new BrowserWindow({
    x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height,
    transparent: true, backgroundColor: '#00000000', frame: false, hasShadow: false,
    resizable: false, movable: true, minimizable: false, maximizable: false,
    skipTaskbar: true,
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  gymLeaderWindow = win;
  win.setAlwaysOnTop(true, 'floating');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.loadFile(join(__dirname, '../renderer/gym-leader-window.html'));
  win.webContents.once('did-finish-load', sendGymLeaderState);
  win.on('closed', () => {
    if (gymLeaderWindow !== win) return;
    gymLeaderWindow = null;
    clearGymLeaderExpiry();
    if (currentGymEncounter && !currentBattle) {
      currentGymEncounter = null;
      scheduleNextGymLeader(Date.now(), TRAINER_RETRY_MS);
    }
  });
  gymLeaderExpiryTimer = setTimeout(() => {
    if (currentGymEncounter?.id === encounter.id && !currentBattle) finishUnclaimedGymLeader();
  }, Math.max(0, encounter.expiresAt - Date.now()));
}

function prepareAndShowTrainer(forcedChallenge = null) {
  if (encounterPreparing || gymLeaderPreparing || currentGymEncounter || currentEncounter || currentBattle || !state?.hatched) return;
  const challenge = forcedChallenge || readyChallenge(state);
  if (!challenge) return;
  nextGymLeaderAt = 0;
  currentGymEncounter = {
    id: randomUUID(),
    expiresAt: Date.now() + TRAINER_APPEARANCE_MS,
    error: null,
    challenge,
  };
  createGymLeaderWindow(currentGymEncounter);
}

async function acceptTrainerChallenge(encounterId) {
  if (!currentGymEncounter || currentGymEncounter.id !== encounterId || currentBattle || gymLeaderPreparing) return;
  if (Date.now() >= currentGymEncounter.expiresAt) {
    finishUnclaimedGymLeader();
    return;
  }
  gymLeaderPreparing = true;
  currentGymEncounter.error = null;
  sendGymLeaderState();
  const acceptedId = currentGymEncounter.id;
  const challenge = currentGymEncounter.challenge;
  try {
    const team = await Promise.all(challenge.team.map(async (member) => {
      const prepared = await prepareWildPokemon({
        cacheDir: dataDir(),
        speciesId: member.speciesId,
        level: member.level,
      });
      return {
        ...prepared,
        ...member,
        dvs: { ...challenge.dvs },
        moveIds: [...(member.moveIds || prepared.moveIds)],
        smart: challenge.smart,
      };
    }));
    if (!currentGymEncounter || currentGymEncounter.id !== acceptedId || currentBattle) return;
    const anchorBounds = gymLeaderWindow && !gymLeaderWindow.isDestroyed()
      ? gymLeaderWindow.getBounds()
      : mainWindow?.getBounds();
    closeGymLeaderWindow();
    currentGymEncounter = null;
    startTrainerBattle(team, anchorBounds, challenge);
  } catch {
    if (currentGymEncounter?.id === acceptedId) {
      currentGymEncounter.error = '포켓몬을 준비하지 못했습니다. 잠시 뒤 다시 도전해 주세요.';
    }
  } finally {
    gymLeaderPreparing = false;
    sendGymLeaderState();
  }
}

function blockTrainerAfterLoss() {
  trainerBlockedUntil = Date.now() + TRAINER_LOSS_RETRY_MS;
  scheduleNextGymLeader(Date.now(), TRAINER_LOSS_RETRY_MS);
}

// 스토리 탭에서 지금 부를 수 없는 이유. 부를 수 있으면 null.
function trainerCallError() {
  if (!readyChallenge(state)) return '아직 조건을 채우지 못했습니다';
  if (currentBattle || currentEncounter || currentGymEncounter || encounterPreparing) return '다른 만남이 진행 중입니다';
  const minutes = Math.ceil((trainerBlockedUntil - Date.now()) / 60_000);
  return minutes > 0 ? `포켓몬이 쉬고 있습니다. ${minutes}분 뒤에 다시 도전하세요` : null;
}

function callTrainer() {
  const error = trainerCallError();
  if (!error) prepareAndShowTrainer();
  return error;
}

function runGymLeaderScheduler(now = Date.now()) {
  if (!readyChallenge(state)) {
    nextGymLeaderAt = 0;
    return;
  }
  if (currentGymEncounter || currentEncounter || currentBattle || encounterPreparing || gymLeaderPreparing) return;
  if (!nextGymLeaderAt) scheduleNextGymLeader(now);
  if (now >= nextGymLeaderAt) prepareAndShowTrainer();
}

// ---- AI-GENERATED: 야생 조우와 2세대 전투 창 수명주기 ----
function scheduleNextEncounter(now = Date.now()) {
  nextEncounterAt = state?.hatched ? now + nextEncounterDelayMs(Math.random) : 0;
}

function clearEncounterExpiry() {
  if (encounterExpiryTimer) clearTimeout(encounterExpiryTimer);
  encounterExpiryTimer = null;
}

function closeWildWindow() {
  clearEncounterExpiry();
  const win = wildWindow;
  wildWindow = null;
  if (win && !win.isDestroyed()) win.close();
}

function finishUnclaimedEncounter() {
  closeWildWindow();
  currentEncounter = null;
  scheduleNextEncounter();
}

function sendWildState() {
  if (!wildWindow || wildWindow.isDestroyed() || !currentEncounter) return;
  wildWindow.webContents.send('wild-state', {
    id: currentEncounter.id,
    speciesId: currentEncounter.speciesId,
    name: currentEncounter.name,
    level: currentEncounter.level,
    sprite: currentEncounter.sprite,
    cry: currentEncounter.cry,
    expiresAt: currentEncounter.expiresAt,
  });
}

function createWildWindow(encounter) {
  const display = mainWindow && !mainWindow.isDestroyed()
    ? screen.getDisplayMatching(mainWindow.getBounds())
    : screen.getPrimaryDisplay();
  const area = display.workArea;
  const xRange = Math.max(1, area.width - WILD_WINDOW_WIDTH);
  const yRange = Math.max(1, area.height - WILD_WINDOW_HEIGHT);
  const x = area.x + Math.floor(Math.random() * xRange);
  const y = area.y + Math.floor(Math.random() * yRange);
  const win = new BrowserWindow({
    x, y, width: WILD_WINDOW_WIDTH, height: WILD_WINDOW_HEIGHT,
    transparent: true, backgroundColor: '#00000000', frame: false, hasShadow: false,
    resizable: false, movable: false, minimizable: false, maximizable: false,
    skipTaskbar: true,
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  wildWindow = win;
  win.setBackgroundColor('#00000000');
  win.setAlwaysOnTop(true, 'floating');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.loadFile(join(__dirname, '../renderer/wild-encounter.html'));
  win.webContents.once('did-finish-load', sendWildState);
  win.on('closed', () => {
    if (wildWindow !== win) return;
    wildWindow = null;
    clearEncounterExpiry();
    if (currentEncounter && !currentBattle) {
      currentEncounter = null;
      scheduleNextEncounter();
    }
  });
  encounterExpiryTimer = setTimeout(() => {
    if (currentEncounter?.id === encounter.id && !currentBattle) finishUnclaimedEncounter();
  }, Math.max(0, encounter.expiresAt - Date.now()));
}

async function prepareAndShowWildEncounter(force = false) {
  if (encounterPreparing || currentEncounter || currentGymEncounter || currentBattle || !state?.hatched) return;
  const now = Date.now();
  const cooldownUntil = state.battleProfile?.encounterCooldownUntil || 0;
  if (!force && !canScheduleEncounter({ hatched: true, cooldownUntil }, now)) return;
  encounterPreparing = true;
  nextEncounterAt = 0;
  try {
    const selected = chooseWildEncounter(state, { period: process.env.POCKETMON_FORCE_TIME });
    const prepared = await prepareWildPokemon({ cacheDir: dataDir(), ...selected });
    if (currentEncounter || currentGymEncounter || currentBattle || !state?.hatched) return;
    const duration = wildAppearanceDurationMs(Math.random);
    currentEncounter = {
      id: randomUUID(),
      ...selected,
      ...prepared,
      expiresAt: Date.now() + duration,
    };
    updateCollection(recordWildAppearance(state.collection, selected.catalogId));
    createWildWindow(currentEncounter);
  } catch {
    scheduleNextEncounter();
  } finally {
    encounterPreparing = false;
  }
}

function runEncounterScheduler(now = Date.now()) {
  if (!state?.hatched || currentEncounter || currentGymEncounter || currentBattle || encounterPreparing) return;
  const cooldownUntil = state.battleProfile?.encounterCooldownUntil || 0;
  if (!canScheduleEncounter({ hatched: true, cooldownUntil }, now)) {
    nextEncounterAt = 0;
    return;
  }
  if (!nextEncounterAt) scheduleNextEncounter(now);
  if (now >= nextEncounterAt) prepareAndShowWildEncounter();
}

function battlePayload(events = [], previousBattle = null) {
  if (!currentBattle) return null;
  return {
    battleId: currentBattle.id,
    turn: currentBattle.battle.turn,
    resolving: currentBattle.resolving,
    reward: currentBattle.reward,
    totalXp: state?.xp || 0,
    level: state?.level || 1,
    resultChanges: currentBattle.resultChanges,
    battle: currentBattle.battle,
    previousBattle,
    events,
    party: currentBattle.roster.map(({ sprite, spriteIsBack, moves }) => ({ sprite, spriteIsBack, moves })),
    ...battleActionContext(),
    enemySprite: currentBattle.encounter.sprite,
    enemyCry: currentBattle.encounter.cry,
    canRun: currentBattle.canRun,
    trainerName: currentBattle.trainerName,
    trainerClass: currentBattle.trainerClass,
    trainerSprite: currentBattle.trainerSprite,
    playerTrainerSprite: currentBattle.playerTrainerSprite,
    trainerWinLine: currentBattle.challenge?.winLine,
    trainerHasNext: currentBattle.kind === 'trainer'
      && currentBattle.battle.winner === 'player'
      && currentBattle.teamIndex < currentBattle.team.length - 1,
    trainerTeamIndex: currentBattle.teamIndex,
    trainerTeamSize: currentBattle.team?.length || 0,
    opponentSequence: currentBattle.opponentSequence,
  };
}

function sendBattleState(events = [], previousBattle = null) {
  if (!battleWindow || battleWindow.isDestroyed()) return;
  const payload = battlePayload(events, previousBattle);
  if (payload) battleWindow.webContents.send('battle-state', payload);
}

function clearBattleEffects(closeCurrent = false) {
  for (const timer of battleEffectTimers) clearTimeout(timer);
  battleEffectTimers = [];
  if (closeCurrent && effectWin && !effectWin.isDestroyed()) effectWin.close();
  if (closeCurrent) effectWin = null;
}

function restorePetWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.showInactive();
    broadcastState(currentBattle?.resultChanges || {});
  }
}

function finishBattleSession() {
  if (battleTurnTimer) clearTimeout(battleTurnTimer);
  battleTurnTimer = null;
  clearBattleEffects(true);
  const win = battleWindow;
  const lostToTrainer = currentBattle?.kind === 'trainer' && currentBattle.battle.winner !== 'player';
  battleWindow = null;
  restorePetWindow();
  currentBattle = null;
  if (win && !win.isDestroyed()) win.close();
  nextEncounterAt = 0;
  if (lostToTrainer) blockTrainerAfterLoss();
}

function createBattleWindow(anchorBounds) {
  const display = anchorBounds
    ? screen.getDisplayMatching(anchorBounds)
    : (mainWindow && !mainWindow.isDestroyed()
      ? screen.getDisplayMatching(mainWindow.getBounds())
      : screen.getPrimaryDisplay());
  const bounds = battleWindowBounds(display.workArea, anchorBounds, {
    width: BATTLE_WINDOW_WIDTH,
    height: BATTLE_WINDOW_HEIGHT,
  });
  const win = new BrowserWindow({
    x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height,
    transparent: true, backgroundColor: '#00000000', frame: false, hasShadow: false,
    resizable: false, movable: true, minimizable: false, maximizable: false,
    skipTaskbar: true,
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      autoplayPolicy: 'no-user-gesture-required',
      backgroundThrottling: false,
    },
  });
  battleWindow = win;
  win.webContents.setAudioMuted(false);
  win.setBackgroundColor('#00000000');
  win.setAlwaysOnTop(true, 'floating');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.loadFile(join(__dirname, '../renderer/battle-window.html'));
  win.webContents.once('did-finish-load', () => sendBattleState());
  win.on('closed', () => {
    if (battleWindow !== win) return;
    battleWindow = null;
    if (battleTurnTimer) clearTimeout(battleTurnTimer);
    battleTurnTimer = null;
    clearBattleEffects(true);
    const lostToTrainer = currentBattle?.kind === 'trainer' && currentBattle.battle.winner !== 'player';
    restorePetWindow();
    currentBattle = null;
    nextEncounterAt = 0;
    if (lostToTrainer) blockTrainerAfterLoss();
  });
}

function updateCollection(collection) {
  state = { ...state, collection };
  saveState(dataDir(), state);
  collectionWindow.refresh();
}

// 스프라이트가 없어도 정면 그림이나 이름만으로 싸울 수 있으므로 실패는 다음 기회에 다시 받는다.
function cacheSprites(speciesId) {
  cachePokemonSprites({ cacheDir: dataDir(), speciesId })
    .then(() => collectionWindow.refresh())
    .catch(() => {});
}

function battleActionContext() {
  return {
    battleKind: currentBattle.kind,
    bag: state.collection.bag,
    storageFull: isStorageFull(state.collection),
  };
}

function activeRosterEntry() {
  return currentBattle.roster[currentBattle.battle.active];
}

function withDvs(encounter) {
  return { ...encounter, dvs: encounter.dvs || createBattleProfile(Math.random).dvs };
}

function enemyCombatant({ speciesId, name, level, dvs, moveIds, smart }) {
  return { speciesId, name, level, dvs, statExp: {}, moves: moveIds, smart };
}

function partnerForBattle() {
  const stage = state.stage || 0;
  const back = backSpriteDataUrl(state.species, stage);
  return {
    id: null, // 파트너의 경험치는 state.xp가 따로 관리한다
    speciesId: dexLine(state.species)[stage],
    name: getSpeciesByKey(state.species).stages[stage].name,
    level: state.level,
    dvs: state.battleProfile.dvs,
    statExp: state.battleProfile.statExp,
    moves: partnerBattleMoves(state.species, stage),
    sprite: back || spriteDataUrl(state.species, stage),
    spriteIsBack: Boolean(back),
  };
}

function companionForBattle({ id, speciesId, xp, dvs, statExp }) {
  const level = levelForExperience(speciesId, xp);
  const back = cachedPokemonSprite(dataDir(), speciesId, { back: true });
  if (!back) cacheSprites(speciesId);
  return {
    id, speciesId, name: speciesName(speciesId), level, dvs, statExp,
    moves: movesForLevel(speciesId, level),
    sprite: back || cachedPokemonSprite(dataDir(), speciesId),
    spriteIsBack: Boolean(back),
  };
}

// roster는 화면·보상용 정보이고 순서가 battle.party와 같다.
function createBattleForEncounter(source) {
  const encounter = withDvs(source);
  const roster = [partnerForBattle(), ...partyPokemon(state.collection).map(companionForBattle)];
  const [player, ...party] = roster.map(({ speciesId, name, level, dvs, statExp, moves }) => (
    { speciesId, name, level, dvs, statExp, moves: moves.map(({ id, slug }) => (id ? { id, slug } : slug)) }
  ));
  updateCollection(recordSeen(state.collection, encounter.speciesId));
  return { encounter, roster, battle: createGen2Battle({ player, enemy: enemyCombatant(encounter), party }) };
}

function startBattle(encounter) {
  const encounterBounds = wildWindow && !wildWindow.isDestroyed()
    ? wildWindow.getBounds()
    : null;
  state = ensureBattleProfile(state, Math.random);
  const prepared = createBattleForEncounter(encounter);
  currentBattle = {
    id: randomUUID(),
    ...prepared,
    kind: 'wild',
    canRun: true,
    trainerName: null,
    team: [],
    teamIndex: 0,
    opponentSequence: 0,
    resolving: false,
    outcomeCommitted: false,
    reward: 0,
    resultChanges: {},
  };
  currentEncounter = null;
  closeWildWindow();
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide();
  createBattleWindow(encounterBounds);
}

function startTrainerBattle(team, anchorBounds, challenge) {
  if (!Array.isArray(team) || !team.length || currentBattle) return;
  state = ensureBattleProfile(state, Math.random);
  const prepared = createBattleForEncounter(team[0]);
  currentBattle = {
    id: randomUUID(),
    ...prepared,
    kind: 'trainer',
    canRun: false,
    challenge,
    trainerName: challenge.name,
    trainerClass: challenge.trainerClass,
    trainerSprite: trainerSprite(challenge),
    playerTrainerSprite: CHRIS_BACK_SPRITE_DATA_URL,
    team,
    teamIndex: 0,
    opponentSequence: 0,
    resolving: false,
    outcomeCommitted: false,
    reward: 0,
    resultChanges: {},
  };
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide();
  createBattleWindow(anchorBounds);
}

function trainerWinLineShown() {
  return currentBattle.kind === 'trainer' && currentBattle.battle.winner === 'player';
}

function trainerHasNextOpponent() {
  return currentBattle?.kind === 'trainer'
    && currentBattle.battle.winner === 'player'
    && currentBattle.teamIndex < currentBattle.team.length - 1;
}

function advanceTrainerOpponent() {
  if (!trainerHasNextOpponent()) return false;
  currentBattle.teamIndex += 1;
  currentBattle.encounter = currentBattle.team[currentBattle.teamIndex];
  // 원작처럼 파티 전체의 피해를 이어 가면 동료가 없는 플레이어에게 불공정하다.
  // 상대 교체마다 서 있는 아군을 회복하고, 쓰러진 동료만 그대로 둔다.
  currentBattle.encounter = withDvs(currentBattle.encounter);
  currentBattle.battle = advanceGen2Opponent(currentBattle.battle, enemyCombatant(currentBattle.encounter));
  updateCollection(recordSeen(state.collection, currentBattle.encounter.speciesId));
  currentBattle.opponentSequence += 1;
  currentBattle.resolving = true;
  sendBattleState();
  battleTurnTimer = setTimeout(() => {
    battleTurnTimer = null;
    if (!currentBattle || currentBattle.kind !== 'trainer') return;
    currentBattle.resolving = false;
    sendBattleState();
  }, BATTLE_ACTION_MS);
  return true;
}

function commitBattleOutcome() {
  if (!currentBattle || currentBattle.outcomeCommitted || !currentBattle.battle.winner) return;
  currentBattle.outcomeCommitted = true;
  if (currentBattle.battle.winner === 'player') {
    const defeated = currentBattle.kind === 'trainer' ? currentBattle.team : [currentBattle.encounter];
    const fullReward = currentBattle.kind === 'trainer'
      ? trainerBattleExperience(defeated, wildBattleExperience)
      : wildBattleExperience(currentBattle.encounter.speciesId, currentBattle.encounter.level);
    const reward = currentBattle.kind === 'trainer' ? fullReward : partnerWildExperience(state.level, fullReward);
    let battleProfile = state.battleProfile;
    for (const opponent of defeated) {
      battleProfile = recordBattleVictory(battleProfile, opponent.speciesId);
    }
    state = { ...state, battleProfile };
    const applied = applyBattleExperience(state, reward);
    state = applied.state;
    currentBattle.reward = reward;
    currentBattle.resultChanges = { ...applied.changes, battleWon: true };
    if (currentBattle.kind === 'trainer') {
      const { badgeName, kind } = currentBattle.challenge;
      state = recordChallengeVictory(state, currentBattle.challenge.id);
      if (badgeName) currentBattle.resultChanges.badgeEarned = badgeName;
      if (kind === 'champion') currentBattle.resultChanges.becameChampion = true;
    }
    // 싸움에 나와 끝까지 서 있던 동료는 원작 경험치를 각자 전부 받는다.
    const fighters = currentBattle.battle.party
      .map((member, index) => (member.participated && member.hp > 0 ? currentBattle.roster[index].id : null))
      .filter(Boolean);
    state = {
      ...state,
      collection: awardExperience(state.collection, fighters, fullReward, defeated.map(({ speciesId }) => speciesId)),
    };
  } else if (currentBattle.battle.winner === 'caught') {
    const { speciesId, name, level, dvs } = currentBattle.encounter;
    const id = randomUUID();
    const collection = addCaughtPokemon(state.collection, { id, speciesId, level, dvs });
    state = { ...state, collection };
    currentBattle.resultChanges = { caughtName: name, joinedParty: collection.party.includes(id) };
    cacheSprites(speciesId);
  } else {
    state = { ...state, battleProfile: recordBattleLoss(state.battleProfile, Date.now()) };
    currentBattle.resultChanges = { battleLost: true };
  }
  saveState(dataDir(), state);
  collectionWindow.refresh();
}

function moveEventsUntilNextAction(events, index) {
  const next = events.findIndex((event, eventIndex) => eventIndex > index
    && ['move', 'unable'].includes(event.kind));
  return events.slice(index + 1, next < 0 ? events.length : next);
}

function effectForMoveEvent(event) {
  if (!currentBattle || event.kind !== 'move') return null;
  if (event.actor === 'player') {
    const own = activeRosterEntry().moves.find((entry) => entry.slug === event.moveSlug);
    if (own) return own.effect;
  }
  return gen2BattleEffectForMove({ ...getGen2MoveById(event.moveId), slug: moveSlug(event.moveId) });
}

function playResolvedBattleEffects(events) {
  if (!currentBattle) return 0;
  clearBattleEffects(true);
  const battleId = currentBattle.id;
  let lastEffectAt = 0;

  battleEventSchedule(events).forEach(({ event, at }, index) => {
    if (event.kind !== 'move') return;
    const resolution = moveEventsUntilNextAction(events, index);
    const target = event.actor === 'player' ? 'enemy' : 'player';
    const chargeOnly = resolution.some((entry) => entry.kind === 'charge' && entry.actor === event.actor)
      && !resolution.some((entry) => entry.kind === 'damage' && entry.target === target);
    const effect = chargeOnly ? null : effectForMoveEvent(event);
    if (!effect) return;
    lastEffectAt = Math.max(lastEffectAt, at);
    const play = () => {
      if (!currentBattle || currentBattle.id !== battleId || !battleWindow || battleWindow.isDestroyed()) return;
      playSkillEffect(effect, { layout: 'battle', actor: event.actor }, battleWindow.getBounds());
    };
    if (at === 0) play();
    else battleEffectTimers.push(setTimeout(play, at));
  });
  return lastEffectAt;
}

function resolveBattleAction(payload) {
  if (!currentBattle || currentBattle.resolving || currentBattle.battle.winner) return;
  if (payload?.battleId !== currentBattle.id || Number(payload?.turn) !== currentBattle.battle.turn) return;
  const { action } = payload;
  if (battleActionError(currentBattle.battle, action, battleActionContext())) return;
  currentBattle.resolving = true;
  const previousBattle = currentBattle.battle;
  const result = resolveGen2Action(previousBattle, action, Math.random);
  currentBattle.battle = result.state;
  const usedItem = { ball: 'poke-ball', potion: 'potion' }[action.type];
  if (usedItem) updateCollection(changeItem(state.collection, usedItem, -1));
  const hasNextTrainerOpponent = trainerHasNextOpponent();
  if (!hasNextTrainerOpponent) commitBattleOutcome();
  sendBattleState(result.events, previousBattle);
  const lastEffectAt = playResolvedBattleEffects(result.events);
  const timelineEnd = battleTimelineDuration(result.events);
  const effectsEnd = lastEffectAt + BATTLE_ACTION_MS;
  const resultDelay = Math.max(
    effectsEnd,
    timelineEnd + (currentBattle.battle.winner ? RESULT_HOLD_MS : BATTLE_DETAIL_MS)
      + (currentBattle.outcomeCommitted && trainerWinLineShown() ? TRAINER_WIN_LINE_MS : 0),
  );
  battleTurnTimer = setTimeout(() => {
    battleTurnTimer = null;
    if (!currentBattle) return;
    if (currentBattle.battle.winner) {
      if (advanceTrainerOpponent()) return;
      finishBattleSession();
      return;
    }
    currentBattle.resolving = false;
    sendBattleState();
  }, resultDelay);
}

function runTick() {
  const today = localDateKey(); // UTC가 아니라 로컬 자정 기준 — KST에서 오전 9시 리셋 방지
  const result = tick({ state, readEvents, readSessionEvents, today });
  state = result.state;
  saveState(dataDir(), state);
  driftWindow(result.activity);
  // 만남이 끝나거나 휴식 시간이 줄면 스토리 탭의 도전 버튼도 따라 바뀌어야 한다.
  const callError = trainerCallError();
  if (Object.keys(result.changes.items).length || callError !== lastTrainerCallError) collectionWindow.refresh();
  lastTrainerCallError = callError;
  const customSprites = refreshCustomSpritesIfChanged();
  if (customSprites) result.customSprites = customSprites; // 최초 1회 + 변경 시에만 포함
  attachCry(result); // 종/단계 바뀌었고 파일 준비되면 울음소리 data URL 전달
  attachMoves(result); // 종 바뀌었고 무브 캐시 준비되면 실제 기술명 전달
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('state', result);
  }
  runGymLeaderScheduler();
  runEncounterScheduler();
}

function createWindow() {
  const { workArea } = screen.getPrimaryDisplay();
  mainWindow = new BrowserWindow({
    width: WINDOW_SIZE,
    height: WINDOW_HEIGHT,
    x: Math.floor(workArea.x + workArea.width / 2 - WINDOW_SIZE / 2),
    y: workArea.y + workArea.height - WINDOW_HEIGHT - 24,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    resizable: false,
    movable: true,
    skipTaskbar: true,
    hasShadow: false,
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      // sandbox:false — package.json "type":"module" 하의 ESM preload.js(import 문법)
      // 로딩 호환성을 위해 비활성화(Electron 버전별 샌드박스 ESM 프리로드 지원이
      // 불안정할 수 있어 안전한 쪽 선택). 디스플레이 없는 환경이라 실행 미검증 — 수동 확인 필요.
      sandbox: false,
    },
  });
  mainWindow.setAlwaysOnTop(true, 'screen-saver');
  mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  mainWindow.loadFile(join(__dirname, '../renderer/pet-window.html'));
}

// 부화/진화 등 상태 변화를 즉시 렌더러에 알림(다음 tick을 기다리지 않고).
function broadcastState(changes) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const payload = {
    state,
    changes: { leveledUp: false, evolved: false, xpGained: 0, reactions: 0, ...changes },
    activity: { busy: Boolean(state?.busy), skillPulse: false },
  };
  attachCry(payload);
  attachMoves(payload);
  mainWindow.webContents.send('state', payload);
  collectionWindow.refresh();
}

function sendMenuCommand(command) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.show();
  // 별도 채널을 추가하지 않고 기존 'state' 페이로드에 명령을 실어 보낸다
  // (preload.js는 onState(cb) 하나만 노출 — 렌더러가 payload.command로 분기).
  mainWindow.webContents.send('state', {
    state,
    changes: { leveledUp: false, evolved: false, xpGained: 0, reactions: 0 },
    activity: { busy: Boolean(state?.busy), skillPulse: false },
    command,
  });
}

async function toggleHooks() {
  const installed = hookInstaller.isInstalled();
  const { response } = await dialog.showMessageBox({
    type: 'question',
    buttons: [installed ? '해제' : '연결', '취소'],
    defaultId: 0,
    cancelId: 1,
    message: installed ? 'Claude Code 훅을 해제할까요?' : 'Claude Code 훅을 연결할까요?',
    detail: `${HOOK_SETTINGS_FILE}의 hooks에서 이 앱의 항목만 ${installed ? '지웁니다' : '추가합니다'}. `
      + '바꾸기 전 파일은 settings.json.pocketmon-backup으로 남깁니다.',
  });
  if (response !== 0) return;
  try {
    if (installed) hookInstaller.uninstall();
    else hookInstaller.install();
  } catch (error) {
    dialog.showErrorBox('Claude Code 설정을 바꾸지 못했습니다', `${error.message}\n설정 파일은 그대로 두었습니다.`);
  }
}

function createTray() {
  const icon = nativeImage.createFromBuffer(Buffer.from(TRAY_ICON_PNG_BASE64, 'base64'));
  tray = new Tray(icon);
  tray.setToolTip('포켓몬 버디');
  // 훅 등록 상태가 앱 밖에서도 바뀔 수 있어 메뉴는 열 때마다 새로 만든다.
  const openMenu = () => tray.popUpContextMenu(Menu.buildFromTemplate([
    { label: '상태 보기', click: () => sendMenuCommand('showStatus') },
    { label: '스토리·포켓몬·도감·가방', click: () => collectionWindow.open() },
    { label: '첫 만남 다시보기', click: () => sendMenuCommand('replayIntro') },
    { type: 'separator' },
    {
      label: 'Claude Code 훅 연결',
      type: 'checkbox',
      checked: hookInstaller.isInstalled(),
      click: toggleHooks,
    },
    { label: '포켓몬 데이터 받기(PokéAPI)', click: () => { if (state?.hatched) fetchPokeApiRoster(); } },
    { type: 'separator' },
    { label: '종료', click: () => app.quit() },
  ]));
  tray.on('right-click', openMenu);
  tray.on('click', openMenu);
}

app.whenReady().then(() => {
  if (process.platform === 'darwin' && app.dock) app.dock.hide();

  const dir = dataDir();
  eventsOffset = loadOffset(); // 영속된 오프셋부터 재개(재시작 시 전체 replay 방지)
  // 최초엔 알 상태(자동 뽑기 없음). 종은 부화("!" 클릭) 시에만 랜덤 결정된다.
  state = loadState(dir);
  state = { ...state, busy: false }; // 재시작 잔여 busy 무시
  state = ensureBattleProfile(state, Math.random); // 기존 세이브는 최초 1회 DV/stat EXP 생성
  saveState(dir, state);

  // 이미 부화한 경우 12마리 골드판 스프라이트와 24개 기술을 모두 비동기 캐시한다.
  if (state.hatched && state.species) fetchPokeApiRoster();

  // 렌더러의 수동 드래그 → 창 이동. 네이티브 -webkit-app-region:drag 대신 이 경로를 쓴다
  // (그래야 캔버스 클릭=핀 토글이 드래그 히트테스트에 먹히지 않는다).
  ipcMain.on('pkmn:move-window', (_e, { dx, dy }) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const [x, y] = mainWindow.getPosition();
    mainWindow.setPosition(Math.round(x + dx), Math.round(y + dy));
    lastManualMoveAt = Date.now();
  });

  // 더블클릭 상세 패널: 열리면 창을 확장해 패널을 담고, 닫히면 원래 크기로 원복.
  // 좌상단(펫 위치)은 유지하고 아래/오른쪽으로만 커지도록 x,y는 그대로 둔다.
  ipcMain.on('pkmn:set-detail', (_e, open) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const [x, y] = mainWindow.getPosition();
    const w = open ? DETAIL_WIDTH : WINDOW_SIZE;
    const h = open ? DETAIL_HEIGHT : WINDOW_HEIGHT;
    mainWindow.setBounds({ x, y, width: w, height: h });
  });

  // 기술 선택 → 투명·클릭통과 오버레이에서 마우스를 조준해 발사.
  ipcMain.on('pkmn:play-skill', (_e, effect) => playAimedSkill(effect));

  ipcMain.on('pkmn:accept-encounter', (_e, encounterId) => {
    if (!currentEncounter || currentEncounter.id !== encounterId || currentBattle) return;
    if (Date.now() >= currentEncounter.expiresAt) {
      finishUnclaimedEncounter();
      return;
    }
    startBattle(currentEncounter);
  });

  ipcMain.on('pkmn:accept-gym-leader', (_e, encounterId) => {
    acceptTrainerChallenge(encounterId);
  });

  ipcMain.on('pkmn:dismiss-gym-leader', (_e, encounterId) => {
    if (currentGymEncounter?.id === encounterId && !gymLeaderPreparing) finishUnclaimedGymLeader();
  });

  ipcMain.on('pkmn:battle-action', (_e, payload) => resolveBattleAction(payload));

  ipcMain.on('pkmn:leave-battle', (_e, battleId) => {
    if (!currentBattle || currentBattle.id !== battleId || currentBattle.outcomeCommitted) return;
    if (!currentBattle.canRun) return;
    finishBattleSession();
  });

  // 부화: 알("!" 클릭) → 종을 랜덤 결정(rollStarter, Math.random)하고 hatched=true.
  // 종은 이 순간에만 정해지므로 미리 알 수 없고, 결과는 서명 저장되어 편집 시 리셋된다.
  ipcMain.on('pkmn:hatch', () => {
    if (!state || state.hatched) return;
    state = rollStarter(state, Math.random); // species 결정 + locked
    state = { ...state, hatched: true };
    state = ensureBattleProfile(state, Math.random);
    saveState(dataDir(), state);
    scheduleNextEncounter();
    fetchPokeApiRoster();                // 12마리 골드판 스프라이트와 24개 기술 선행 캐시
    playSkillEffect('hatch');            // 화면 전체 부화 연출
    broadcastState({ hatched: true });
  });

  // 진화: 레벨이 허용할 때만("!" 클릭) stage +1. 자동 진화 아님.
  ipcMain.on('pkmn:evolve', () => {
    if (!state || !state.hatched) return;
    if (!canEvolve(getSpeciesByKey(state.species), state.level, state.stage)) return;
    const oldStage = state.stage || 0;
    // 진화 연출에 쓸 이전/다음 폼 스프라이트(있으면 가운데에서 변신 연출).
    const from = spriteDataUrl(state.species, oldStage);
    const to = spriteDataUrl(state.species, oldStage + 1);
    state = { ...state, stage: oldStage + 1 };
    saveState(dataDir(), state);
    fetchSpeciesSprites(state.species); // 새 단계 스프라이트 보장(없었을 경우)
    fetchMoves(state.species, state.stage); // 새 단계 기술 보장(미리 안 받았을 경우)
    const opts = {};
    if (from) opts.from = from;
    if (to) opts.to = to;
    playSkillEffect('evolve', opts);    // 화면 가운데 변신 + 전체 연출
    broadcastState({ evolved: true });
  });

  createWindow();
  createTray();

  intervalId = setInterval(runTick, TICK_MS);
  collectionWindow.register(ipcMain);
  ipcMain.on('pkmn:open-collection', () => collectionWindow.open());
  scheduleNextEncounter();
  scheduleNextGymLeader();
  const forcedTrainer = CHALLENGES.find(({ id }) => id === process.env.POCKETMON_FORCE_TRAINER);
  if (forcedTrainer) setTimeout(() => prepareAndShowTrainer(forcedTrainer), 1_500);
  if (process.env.POCKETMON_FORCE_ENCOUNTER === '1') {
    setTimeout(() => prepareAndShowWildEncounter(true), 1500);
  }
});

app.on('window-all-closed', () => {
  // 트레이 상주 앱 — 창이 닫혀도 종료하지 않는다.
});

app.on('before-quit', () => {
  if (intervalId) clearInterval(intervalId);
  if (encounterExpiryTimer) clearTimeout(encounterExpiryTimer);
  if (gymLeaderExpiryTimer) clearTimeout(gymLeaderExpiryTimer);
  if (battleTurnTimer) clearTimeout(battleTurnTimer);
  clearBattleEffects(true);
});
