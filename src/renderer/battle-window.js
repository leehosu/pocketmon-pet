// AI-GENERATED: 메인 프로세스가 계산한 2세대 전투 스냅샷과 이벤트만 표시한다.
// 화면 구성은 원작(금/은) 배틀 UI를 따른다 — 적 HP박스 좌상단, 아군 HP박스 우하단,
// 하단 텍스트 박스, 기술 선택 시 텍스트 박스를 메뉴가 대체.
import { loadSpriteCutout } from './sprite-alpha.js';
import { createBattleMusic } from './battle-audio.js';
import { battleResultView } from './battle-result.js';
import { TRAINER_WIN_LINE_MS, battleEventSchedule, battleTimelineDuration } from '../core/battle-timeline.js';
import { battleActionError } from '../core/battle-actions.js';
import { ITEMS } from '../core/collection.js';
import {
  battleEventText, hpBarPercent, hpTone, introMessage, promptMessage, moveMenuModel, typeLabel, withParticle,
} from './battle-view.js';

const root = document.getElementById('screen');
const message = document.getElementById('message');
const textbox = document.getElementById('textbox');
const menu = document.getElementById('menu');
const moveList = document.getElementById('move-list');
const commandMenu = document.getElementById('command-menu');
const commandPrompt = document.getElementById('command-prompt');
const fightButton = document.getElementById('fight');
const partyButton = document.getElementById('party-command');
const listMenu = document.getElementById('list-menu');
const listTitle = document.getElementById('list-title');
const listRows = document.getElementById('list-rows');
const listBack = document.getElementById('list-back');
const pokeBall = document.getElementById('poke-ball');
const packButton = document.getElementById('pack-command');
const infoType = document.getElementById('info-type');
const infoPp = document.getElementById('info-pp');
const infoPower = document.getElementById('info-power');
const runButton = document.getElementById('run');
const close = document.getElementById('close');
const musicButton = document.getElementById('music');
const resultPanel = document.getElementById('result');
const resultTitle = document.getElementById('result-title');
const resultXp = document.getElementById('result-xp');
const resultDetail = document.getElementById('result-detail');
const trainerParty = document.getElementById('trainer-party');

let latest = null;
let localLock = false;
let cryPlayed = false;
let introShown = false;
// 시작 연출·등장 대사가 떠 있는 동안에는 메뉴를 열지 않는다(원작도 연출 → 대사 → 행동선택).
let menuSuppressed = false;
let introRunning = false;
let introTimers = [];
let eventTimers = [];
// CSS의 시작 연출 길이와 맞춰야 한다(플래시 .45s → 블라인드 .45s → 슬라이드인 .45s).
const INTRO_ANIM_MS = 1400;
const INTRO_HOLD_MS = 1700;
const spriteSources = new Map();
const battleMusic = createBattleMusic();
let resultShown = false;
let musicMuted = false;
let lastOpponentSequence = null;
let menuMode = 'text';
let commandMessageTimer = null;

async function ensureBattleMusic() {
  if (musicMuted || latest?.battle?.winner) return false;
  const started = await battleMusic.start(latest?.battleKind).catch(() => false);
  musicButton.dataset.audioState = started ? 'playing' : 'blocked';
  if (!started) {
    musicButton.title = '배틀 음악을 재생하려면 클릭';
    musicButton.setAttribute('aria-label', musicButton.title);
  }
  return started;
}

function updateMusicButton() {
  musicButton.setAttribute('aria-pressed', String(!musicMuted));
  musicButton.title = musicMuted ? '배틀 음악 켜기' : '배틀 음악 끄기';
  musicButton.setAttribute('aria-label', musicButton.title);
}

function showTextBox() {
  menuMode = 'text';
  menu.classList.remove('open');
  commandMenu.classList.remove('open');
  listMenu.classList.remove('open');
  textbox.classList.remove('hidden');
}

function showCommandMenu(payload = latest) {
  if (!payload || localLock || payload.resolving || payload.battle.winner || menuSuppressed || resultShown) {
    showTextBox();
    return;
  }
  menuMode = 'command';
  menu.classList.remove('open');
  listMenu.classList.remove('open');
  textbox.classList.add('hidden');
  commandMenu.classList.add('open');
  commandPrompt.textContent = promptMessage(payload.battle.player.name).replace(' ', '\n');
  requestAnimationFrame(() => fightButton.focus());
}

function showMoveMenu() {
  if (!latest || localLock || latest.resolving || latest.battle.winner || menuSuppressed || resultShown) return;
  menuMode = 'moves';
  listMenu.classList.remove('open');
  commandMenu.classList.remove('open');
  textbox.classList.add('hidden');
  menu.classList.add('open');
  requestAnimationFrame(() => moveList.querySelector('button:not(:disabled)')?.focus());
}

function showResult(payload) {
  if (resultShown) return;
  const view = battleResultView(payload);
  if (!view) return;
  resultShown = true;
  resultTitle.textContent = view.title;
  resultXp.textContent = view.xpText;
  resultDetail.textContent = view.detail;
  resultPanel.hidden = false;
  menu.classList.remove('open');
  commandMenu.classList.remove('open');
  listMenu.classList.remove('open');
  textbox.classList.add('hidden');
  if (view.won) battleMusic.playVictory().catch(() => {});
  else battleMusic.stopLoop();
}

function combatantElements(key) {
  const element = document.getElementById(key);
  const box = document.getElementById(`${key}-box`);
  return {
    element,
    canvas: element.querySelector('canvas'),
    name: box.querySelector('.name'),
    level: box.querySelector('.level'),
    hp: box.querySelector('.bar>span'),
    hpnum: box.querySelector('.hpnum'),
  };
}

async function drawSprite(key, src) {
  const elements = combatantElements(key);
  if (spriteSources.get(key) === src) return;
  spriteSources.set(key, src);
  const context = elements.canvas.getContext('2d');
  if (!src) {
    context.clearRect(0, 0, elements.canvas.width, elements.canvas.height);
    return;
  }
  try {
    const sprite = await loadSpriteCutout(src);
    if (spriteSources.get(key) !== src) return; // 읽는 사이 다른 포켓몬으로 바뀌었다
    context.clearRect(0, 0, elements.canvas.width, elements.canvas.height);
    context.imageSmoothingEnabled = false;
    const sourceWidth = sprite.naturalWidth || sprite.width;
    const sourceHeight = sprite.naturalHeight || sprite.height;
    const scale = Math.min(1, elements.canvas.width / sourceWidth, elements.canvas.height / sourceHeight);
    const width = Math.round(sourceWidth * scale);
    const height = Math.round(sourceHeight * scale);
    context.drawImage(
      sprite,
      Math.round((elements.canvas.width - width) / 2),
      elements.canvas.height - height,
      width,
      height,
    );
  } catch { /* 데이터 준비 실패 시 텍스트/HP 전투는 유지 */ }
}

function drawPlayer(payload, index) {
  const { sprite, spriteIsBack } = payload.party[index];
  root.classList.toggle('player-front-fallback', !spriteIsBack);
  drawSprite('player', sprite);
}

function drawTrainerIntroSprites(payload) {
  spriteSources.delete('enemy');
  spriteSources.delete('player');
  drawSprite('enemy', payload.trainerSprite);
  drawSprite('player', payload.playerTrainerSprite);
}

function renderTrainerParty(payload) {
  const isTrainer = payload.battleKind === 'trainer';
  trainerParty.hidden = !isTrainer;
  trainerParty.replaceChildren();
  if (!isTrainer) return;
  for (let index = 0; index < payload.trainerTeamSize; index += 1) {
    const ball = document.createElement('span');
    ball.className = 'party-ball';
    if (index < payload.trainerTeamIndex) ball.classList.add('defeated');
    if (index === payload.trainerTeamIndex) ball.classList.add('active');
    trainerParty.appendChild(ball);
  }
}

function renderCombatant(key, data) {
  const elements = combatantElements(key);
  // 원작 HP박스는 이름과 수치를 나눠 표시한다(적은 수치 비공개 — CSS에서 숨김).
  elements.name.textContent = key === 'enemy' && latest?.battleKind !== 'trainer'
    ? `야생 ${data.name}`
    : data.name;
  elements.level.textContent = `Lv.${data.level}`;
  renderCombatantHp(key, data.hp, data.maxHp);
}

function renderCombatantHp(key, hp, maxHp) {
  const elements = combatantElements(key);
  elements.hp.style.width = `${hpBarPercent(hp, maxHp)}%`;
  elements.hp.dataset.tone = hpTone(hp, maxHp);
  elements.hpnum.textContent = `${hp}/ ${maxHp}`;
}

function playImpact(target) {
  const elements = combatantElements(target);
  const box = document.getElementById(`${target}-box`);
  elements.element.classList.remove('hit');
  box.classList.remove('hp-change');
  void elements.element.offsetWidth;
  elements.element.classList.add('hit');
  box.classList.add('hp-change');
  setTimeout(() => {
    elements.element.classList.remove('hit');
    box.classList.remove('hp-change');
  }, 450);
}

// 볼이 날아가 포켓몬이 들어가고(ball-in), 흔들리다가 나오거나 그대로 잡힌다.
function playBallEvent({ kind }) {
  if (kind === 'ball') {
    pokeBall.className = 'throw';
  } else if (kind === 'shake') {
    root.classList.add('ball-in');
    pokeBall.className = '';
    void pokeBall.offsetWidth;
    pokeBall.className = 'shake';
  } else if (kind === 'caught') {
    root.classList.add('ball-in');
    pokeBall.className = 'caught';
  } else if (kind === 'escape') {
    root.classList.remove('ball-in');
    pokeBall.className = '';
  }
}

function damageFloat(event) {
  const { target } = event;
  const element = document.createElement('span');
  element.className = `damage ${event.kind === 'heal' ? 'heal' : (event.effectiveness > 1 ? 'good' : '')}`;
  element.textContent = event.kind === 'heal' ? `+${event.amount}` : `-${event.amount}`;
  const anchor = combatantElements(target).element;
  const rootRect = root.getBoundingClientRect();
  const rect = anchor.getBoundingClientRect();
  // 화면 패널 기준 좌표로 환산(패널이 화면 가운데 letterbox 되어 있으므로).
  element.style.left = `${rect.left - rootRect.left + rect.width / 2}px`;
  element.style.top = `${rect.top - rootRect.top + rect.height / 2}px`;
  root.appendChild(element);
  setTimeout(() => element.remove(), 950);
}

function playEvents(events) {
  for (const timer of eventTimers) clearTimeout(timer);
  eventTimers = [];
  showTextBox(); // 연출 중에는 원작처럼 텍스트 박스를 보여준다
  let active = latest.previousBattle.active; // 한 턴 안에서도 상대 기술로 포켓몬이 바뀔 수 있다
  battleEventSchedule(events).forEach(({ event, at }) => {
    eventTimers.push(setTimeout(() => {
      if (event.kind === 'switch') active = event.index;
      const text = battleEventText(event, {
        playerName: latest.battle.party[active].name,
        enemyName: latest.battle.enemy.name,
        playerMoves: latest.party[active].moves,
      });
      if (text) message.textContent = text;
      if (event.kind === 'switch') {
        renderCombatant('player', latest.previousBattle.party[event.index]);
        drawPlayer(latest, event.index);
      }
      playBallEvent(event);
      if (!['player', 'enemy'].includes(event.target)) return;
      if (['damage', 'heal'].includes(event.kind)) {
        const combatant = event.target === 'player' ? latest.battle.party[active] : latest.battle.enemy;
        renderCombatantHp(event.target, event.hp, combatant.maxHp);
        damageFloat(event);
      }
      if (event.kind === 'damage') playImpact(event.target);
    }, at));
  });
  const timelineEnd = battleTimelineDuration(events);
  eventTimers.push(setTimeout(() => {
    renderCombatant('player', latest.battle.player);
    renderCombatant('enemy', latest.battle.enemy);
  }, timelineEnd));
  if (latest.battle.winner) {
    eventTimers.push(setTimeout(() => {
      if (latest.trainerHasNext) {
        message.textContent = `${withParticle(latest.trainerName || '관장', ['은', '는'])} 다음 포켓몬을 준비한다!`;
      } else if (latest.trainerWinLine && latest.battle.winner === 'player') {
        message.textContent = `${latest.trainerName}: ${latest.trainerWinLine}`;
        eventTimers.push(setTimeout(() => showResult(latest), TRAINER_WIN_LINE_MS));
      } else {
        showResult(latest);
      }
    }, timelineEnd + 120));
  }
}

function showMoveInfo(move) {
  infoType.textContent = move?.type ? typeLabel(move.type) : '—';
  infoPp.textContent = move?.pp != null ? `${move.pp}/${move.pp}` : '—';
  infoPower.textContent = move?.power != null ? String(move.power) : '—';
}

// 쓸 수 없는 행동이면 이유를 보여주고 메뉴로 돌아온다. 최종 판정은 메인 프로세스가 같은 규칙으로 한다.
function sendAction(action) {
  if (!latest || localLock) return;
  const error = battleActionError(latest.battle, action, latest);
  if (error) {
    showCommandMessage(error);
    return;
  }
  localLock = true;
  renderMoves(latest);
  window.pkmn?.sendBattleAction?.({ battleId: latest.battleId, turn: latest.turn, action });
}

function listRow({ label, detail, hp, maxHp, onSelect }) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'list-row';
  const name = document.createElement('span');
  name.textContent = label;
  button.append(name);
  if (maxHp) {
    const bar = document.createElement('span');
    bar.className = 'bar';
    const fill = document.createElement('span');
    fill.style.width = `${hpBarPercent(hp, maxHp)}%`;
    fill.dataset.tone = hpTone(hp, maxHp);
    bar.append(fill);
    button.append(bar);
  }
  const info = document.createElement('span');
  info.className = 'list-detail';
  info.textContent = detail;
  button.append(info);
  button.addEventListener('click', onSelect);
  return button;
}

function showList({ title, rows, onBack }) {
  menuMode = 'list';
  menu.classList.remove('open');
  commandMenu.classList.remove('open');
  textbox.classList.add('hidden');
  listTitle.textContent = title;
  listRows.replaceChildren(...rows.map(listRow));
  listBack.hidden = !onBack;
  listBack.onclick = onBack;
  listMenu.classList.add('open');
  requestAnimationFrame(() => listRows.querySelector('button')?.focus());
}

function showPartyMenu(type) {
  const { battle } = latest;
  const titles = { switch: '누구를 내보낼까?', potion: '누구에게 쓸까?' };
  let onBack = type === 'switch' ? () => showCommandMenu(latest) : showPackMenu;
  if (battle.mustSwitch) onBack = null;
  showList({
    title: titles[type],
    rows: battle.party.map((member, index) => ({
      label: `${member.name} Lv.${member.level}`,
      detail: member.hp > 0 ? `${member.hp}/${member.maxHp}` : '기절',
      hp: member.hp,
      maxHp: member.maxHp,
      onSelect: () => sendAction({ type, index }),
    })),
    onBack,
  });
}

function showPackMenu() {
  const { bag } = latest;
  showList({
    title: '무엇을 쓸까?',
    rows: [
      { label: ITEMS['poke-ball'].name, detail: `×${bag['poke-ball']}`, onSelect: () => sendAction({ type: 'ball' }) },
      { label: ITEMS.potion.name, detail: `×${bag.potion}`, onSelect: () => showPartyMenu('potion') },
    ],
    onBack: () => showCommandMenu(latest),
  });
}

function showNextMenu(payload) {
  if (payload.battle.mustSwitch && !localLock && !payload.resolving) showPartyMenu('switch');
  else showCommandMenu(payload);
}

function renderMoves(payload) {
  moveList.replaceChildren();
  const disabled = localLock || payload.resolving || Boolean(payload.battle.winner);
  fightButton.disabled = disabled;
  partyButton.disabled = disabled;
  packButton.disabled = disabled;
  runButton.disabled = disabled;
  const model = moveMenuModel(payload.party[payload.battle.active].moves, payload.battle.player.moves);
  showMoveInfo(model[0]);
  for (const move of model) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'move';
    button.textContent = move.name;
    button.disabled = disabled;
    button.addEventListener('mouseenter', () => showMoveInfo(move));
    button.addEventListener('focus', () => showMoveInfo(move));
    button.addEventListener('click', () => {
      if (!button.disabled) sendAction({ type: 'move', move: move.slug });
    });
    moveList.appendChild(button);
  }
  if (disabled || resultShown || menuSuppressed) showTextBox();
  else if (menuMode === 'moves' && !payload.battle.mustSwitch) showMoveMenu();
  else showNextMenu(payload);
}

// 전투 개시 연출: 화면 플래시 → 블라인드 와이프 → 포켓몬 슬라이드 인 → 등장 대사 → 메뉴.
// 연출 자체는 CSS(#screen.intro)가 돌리고, 여기서는 문구와 메뉴 타이밍만 맞춘다.
function startIntro(payload) {
  menuSuppressed = true;
  introRunning = true;
  showTextBox();
  message.textContent = '';
  root.classList.add('intro');
  for (const timer of introTimers) clearTimeout(timer);
  introTimers = [];

  // 슬라이드 인이 끝나는 시점 = 야생 포켓몬이 화면에 자리잡는 순간. 울음소리도 여기서.
  const isTrainer = payload.battleKind === 'trainer';
  root.classList.toggle('trainer-intro', isTrainer);
  introTimers.push(setTimeout(() => {
    root.classList.remove('intro');
    introRunning = false;
    if (!latest || resultShown) return;
    message.textContent = isTrainer
      ? `${withParticle(latest.trainerClass || '트레이너', ['이', '가'])} 승부를 걸어왔다!`
      : introMessage(latest.battle.enemy.name);
    if (!isTrainer) playEnemyCry(latest);
  }, INTRO_ANIM_MS));

  if (isTrainer) {
    introTimers.push(setTimeout(() => {
      if (!latest || resultShown) return;
      root.classList.remove('trainer-intro');
      drawPlayer(latest, latest.battle.active);
      drawSprite('enemy', latest.enemySprite);
      message.textContent = `${withParticle(latest.trainerName || '비상', ['은', '는'])} ${withParticle(latest.battle.enemy.name, ['을', '를'])} 내보냈다!`;
      playEnemyCry(latest);
    }, INTRO_ANIM_MS + INTRO_HOLD_MS));
  }

  introTimers.push(setTimeout(() => {
    menuSuppressed = false;
    if (!latest || latest.battle.winner || resultShown) return;
    message.textContent = promptMessage(latest.battle.player.name);
    renderMoves(latest);
  }, INTRO_ANIM_MS + INTRO_HOLD_MS * (isTrainer ? 2 : 1)));
}

function startOpponentSwitch(payload) {
  menuSuppressed = true;
  cryPlayed = false;
  showTextBox();
  root.classList.remove('opponent-switch');
  void root.offsetWidth;
  root.classList.add('opponent-switch');
  drawSprite('enemy', payload.enemySprite);
  message.textContent = `${withParticle(payload.trainerName || '비상', ['은', '는'])} ${withParticle(payload.battle.enemy.name, ['을', '를'])} 내보냈다!`;
  playEnemyCry(payload);
  introTimers.push(setTimeout(() => {
    root.classList.remove('opponent-switch');
    menuSuppressed = false;
    if (!latest || latest.battle.winner || resultShown) return;
    message.textContent = promptMessage(latest.battle.player.name);
    renderMoves(latest);
  }, 1700));
}

function playEnemyCry(payload) {
  if (cryPlayed || !payload?.enemyCry) return;
  cryPlayed = true;
  try { new Audio(payload.enemyCry).play().catch(() => {}); } catch { /* ignore */ }
}

function render(payload) {
  const opponentChanged = lastOpponentSequence != null
    && payload.opponentSequence !== lastOpponentSequence;
  lastOpponentSequence = payload.opponentSequence;
  latest = payload;
  localLock = Boolean(payload.resolving);
  close.hidden = payload.canRun === false;
  const visibleBattle = payload.events?.length && payload.previousBattle
    ? payload.previousBattle
    : payload.battle;
  renderCombatant('player', visibleBattle.player);
  renderCombatant('enemy', visibleBattle.enemy);
  if (payload.battleKind === 'trainer' && !introShown) drawTrainerIntroSprites(payload);
  else {
    drawPlayer(payload, visibleBattle.active);
    drawSprite('enemy', payload.enemySprite);
  }
  renderTrainerParty(payload);
  ensureBattleMusic();

  if (opponentChanged) {
    startOpponentSwitch(payload);
    return;
  }

  if (payload.events?.length) {
    playEvents(payload.events);
    renderMoves(payload);
  } else if (payload.battle.winner) {
    showResult(payload);
  } else {
    // 첫 턴엔 원작의 전투 개시 연출 → 등장 대사 → 행동 선택 순서를 그대로 태운다.
    if (!introShown) {
      introShown = true;
      startIntro(payload);
    } else {
      message.textContent = promptMessage(payload.battle.player.name);
    }
    renderMoves(payload);
  }

  // 시작 연출 중이면 울음소리는 포켓몬이 자리잡는 순간(startIntro)에 맞춰 재생한다.
  if (!introRunning) playEnemyCry(payload);
}

musicButton.addEventListener('click', () => {
  if (!musicMuted && !battleMusic.isPlaying()) {
    ensureBattleMusic();
    return;
  }
  musicMuted = !musicMuted;
  battleMusic.setMuted(musicMuted);
  updateMusicButton();
  if (!musicMuted) ensureBattleMusic();
});

fightButton.addEventListener('click', () => {
  if (fightButton.disabled || !latest) return;
  renderMoves(latest);
  showMoveMenu();
});

function showCommandMessage(text, holdMs = 900) {
  if (commandMessageTimer) clearTimeout(commandMessageTimer);
  showTextBox();
  message.textContent = text;
  commandMessageTimer = setTimeout(() => {
    commandMessageTimer = null;
    if (!latest || resultShown) return;
    message.textContent = promptMessage(latest.battle.player.name);
    showNextMenu(latest);
  }, holdMs);
}

partyButton.addEventListener('click', () => {
  if (!partyButton.disabled) showPartyMenu('switch');
});

packButton.addEventListener('click', () => {
  if (!packButton.disabled) showPackMenu();
});

runButton.addEventListener('click', async () => {
  if (runButton.disabled || !latest) return;
  if (latest.canRun === false) {
    showCommandMessage('트레이너 배틀에서는 도망칠 수 없다!', 1100);
    return;
  }
  const battleId = latest.battleId;
  localLock = true;
  runButton.disabled = true;
  showTextBox();
  message.textContent = '무사히 도망쳤다!';
  await battleMusic.playRun();
  setTimeout(() => window.pkmn?.leaveBattle?.(battleId), 700);
});

window.addEventListener('pointerdown', ensureBattleMusic, { passive: true });

close.addEventListener('click', () => {
  if (latest?.canRun !== false) window.pkmn?.leaveBattle?.(latest.battleId);
});
window.addEventListener('keydown', (event) => {
  ensureBattleMusic();
  if (event.key === 'Escape' && menuMode === 'moves') showCommandMenu(latest);
  if (event.key === 'Escape' && menuMode === 'list' && !listBack.hidden) listBack.click();
  if (event.key.toLowerCase() === 'm') musicButton.click();
});
window.addEventListener('beforeunload', () => battleMusic.stop());
window.pkmn?.onBattleState?.(render);
updateMusicButton();
