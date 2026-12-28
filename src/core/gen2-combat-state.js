// AI-GENERATED: 2세대 전투 상태의 생성과 기본 조작(HP·상태이상·능력 단계·교체).
import { GOLD_GROWTH } from './data/gold-growth.generated.js';
import { getGen2MoveById, getGen2MoveBySlug, getGen2Species } from './gen2-data.js';
import { applyStatStage, calculateGen2Damage } from './gen2-damage.js';
import { calculateGen2Stats, normalizeDvs } from './gen2-stats.js';

export const STRUGGLE = Object.freeze({
  id: 165,
  slug: 'struggle',
  constant: 'STRUGGLE',
  effect: 'EFFECT_RECOIL_HIT',
  power: 50,
  type: 'normal',
  accuracyByte: 255,
  effectChanceByte: 0,
  typeless: true,
});

const STAGE_TEMPLATE = Object.freeze({
  attack: 0, defense: 0, speed: 0, specialAttack: 0, specialDefense: 0, accuracy: 0, evasion: 0,
});

// 교체하면 사라지는 상태. HP와 주요 상태이상(status, sleepTurns)은 여기에 없다.
const VOLATILE_TEMPLATE = Object.freeze({
  confusionTurns: 0,
  flinched: false,
  chargingMove: null, // 두 턴 기술을 모으는 중
  vanished: null, // 'air' | 'ground'
  lockedMove: null, // 구르기·역린처럼 끝날 때까지 바꿀 수 없는 기술
  lockedTurns: 0,
  rolloutCount: 0,
  furyCutterCount: 0,
  recharging: false,
  protecting: false,
  enduring: false,
  protectCount: 0,
  toxicCount: 0,
  seeded: false,
  cursed: false,
  attracted: false,
  trapped: false,
  bindTurns: 0,
  identified: false,
  lockedOn: false,
  raging: false,
  rageCount: 0,
  encoreMove: null,
  encoreTurns: 0,
  destinyBond: false,
  focused: false,
  curled: false,
  mist: false,
  lastMove: null, // { key, id }
});

const FEMALE_THRESHOLD = Object.freeze({ F12_5: 31, F25: 63, F50: 127, F75: 191 });

export function randomByte(rng) {
  const value = Number(rng());
  return Math.max(0, Math.min(255, Math.floor((Number.isFinite(value) ? value : 0) * 256)));
}

export function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export const moveKey = (move) => move.slug || move.id;

export function moveFrom(value) {
  if (value && typeof value === 'object') {
    if (value.id === STRUGGLE.id) return { ...STRUGGLE };
    const base = value.id ? getGen2MoveById(value.id) : getGen2MoveBySlug(value.slug);
    return base ? { ...base, ...value } : null;
  }
  return typeof value === 'number' ? getGen2MoveById(value) : getGen2MoveBySlug(value);
}

// 2세대는 성별을 따로 정하지 않고 공격·스피드 DV와 종별 비율로 계산한다.
function genderOf(speciesId, dvs) {
  const ratio = GOLD_GROWTH[speciesId].gender;
  if (ratio === 'UNKNOWN') return null;
  if (ratio === 'F0') return 'male';
  if (ratio === 'F100') return 'female';
  const { attack, speed } = normalizeDvs(dvs);
  return attack * 16 + speed <= FEMALE_THRESHOLD[ratio] ? 'female' : 'male';
}

export function resetVolatile(combatant) {
  Object.assign(combatant, VOLATILE_TEMPLATE, { stages: { ...STAGE_TEMPLATE } });
}

export function createCombatant(input) {
  const species = getGen2Species(input.speciesId);
  if (!species) throw new Error(`Unknown Generation II species: ${input.speciesId}`);
  const level = Math.max(1, Math.min(100, Math.floor(Number(input.level) || 1)));
  const stats = calculateGen2Stats(species, level, input.dvs, input.statExp);
  const moves = (input.moves || []).map(moveFrom).filter(Boolean);
  const combatant = {
    speciesId: species.id,
    name: input.name || species.constant,
    level,
    gender: genderOf(species.id, input.dvs),
    types: species.types.slice(),
    stats,
    maxHp: stats.hp,
    hp: stats.hp,
    moves: moves.length ? moves : [{ ...STRUGGLE }],
    status: null,
    sleepTurns: 0,
    smart: Boolean(input.smart), // 관장급 상대만 유리한 기술을 골라 쓴다
    participated: false,
  };
  resetVolatile(combatant);
  return combatant;
}

export function createSide() {
  return { reflect: 0, lightScreen: 0, safeguard: 0, spikes: false, futureSight: null };
}

export const opponentOf = (key) => (key === 'player' ? 'enemy' : 'player');

export function note(events, code, target) {
  events.push({ kind: 'note', code, target });
}

export function fail(events, target, reason) {
  events.push({ kind: 'failed', target, reason });
}

export function hasStandingAlly(state) {
  return state.party.some((member, index) => index !== state.active && member.hp > 0);
}

export function checkFaint(state, key, events) {
  const combatant = state[key];
  if (combatant.hp > 0) return false;
  combatant.hp = 0;
  if (!events.some((event) => event.kind === 'faint' && event.target === key)) {
    events.push({ kind: 'faint', target: key });
  }
  if (state.winner) return true;
  if (key === 'player' && hasStandingAlly(state)) {
    state.mustSwitch = true;
    return true;
  }
  state.mustSwitch = false;
  state.winner = key === 'enemy' ? 'player' : 'enemy';
  return true;
}

export function hurt(state, key, requested, cause, events) {
  const combatant = state[key];
  const amount = Math.min(combatant.hp, Math.max(1, Math.floor(requested)));
  combatant.hp -= amount;
  events.push({ kind: 'damage', target: key, amount, hp: combatant.hp, cause, effectiveness: 1, critical: false });
  return amount;
}

export function heal(state, key, requested, cause, events) {
  const combatant = state[key];
  const amount = Math.min(combatant.maxHp - combatant.hp, Math.max(1, Math.floor(requested)));
  if (amount <= 0) {
    fail(events, key, 'full-hp');
    return 0;
  }
  combatant.hp += amount;
  events.push({ kind: 'heal', target: key, amount, hp: combatant.hp, cause });
  return amount;
}

export function changeStage(state, key, stat, amount, events) {
  const combatant = state[key];
  const before = combatant.stages[stat];
  combatant.stages[stat] = Math.max(-6, Math.min(6, before + amount));
  events.push({ kind: 'stat', target: key, stat, change: combatant.stages[stat] - before, amount });
}

export function statusImmune(target, status) {
  if (status === 'poison') return target.types.includes('poison') || target.types.includes('steel');
  if (status === 'burn') return target.types.includes('fire');
  if (status === 'freeze') return target.types.includes('ice');
  return false;
}

export function canReceiveStatus(state, key, status) {
  const target = state[key];
  return !target.status && !statusImmune(target, status) && state.sides[key].safeguard === 0;
}

export function applyMajorStatus(state, key, status, events, rng) {
  if (!canReceiveStatus(state, key, status)) {
    fail(events, key, 'status');
    return false;
  }
  const target = state[key];
  target.status = status;
  if (status === 'sleep') target.sleepTurns = (randomByte(rng) % 6) + 2; // 1~6턴을 쉰다
  events.push({ kind: 'status', target: key, status });
  return true;
}

export function clearStatus(state, key, events) {
  const target = state[key];
  events.push({ kind: 'status-cleared', target: key, status: target.status });
  target.status = null;
  target.sleepTurns = 0;
  target.toxicCount = 0;
}

export function applyConfusion(state, key, rng, events) {
  const target = state[key];
  if (target.confusionTurns > 0 || state.sides[key].safeguard > 0) {
    fail(events, key, 'confusion');
    return false;
  }
  target.confusionTurns = (randomByte(rng) & 3) + 2;
  events.push({ kind: 'status', target: key, status: 'confusion', turns: target.confusionTurns });
  return true;
}

export function selfConfusionDamage(combatant, rng) {
  return calculateGen2Damage({
    level: combatant.level,
    power: 40,
    attack: applyStatStage(combatant.stats.attack, combatant.stages.attack),
    defense: applyStatStage(combatant.stats.defense, combatant.stages.defense),
    moveType: 'typeless',
    randomByte: Math.max(217, randomByte(rng)),
  }).damage;
}

// 잠듦·풀죽음 등으로 움직이지 못하면 이어 가던 기술이 끊긴다.
export function interruptMove(combatant) {
  combatant.chargingMove = null;
  combatant.vanished = null;
  combatant.lockedMove = null;
  combatant.lockedTurns = 0;
  combatant.rolloutCount = 0;
}

// 지금 고를 수 있는 기술이 하나로 정해져 있으면 그 기술의 key.
export function forcedMoveKey(combatant) {
  return combatant.chargingMove ?? combatant.lockedMove
    ?? (combatant.encoreTurns > 0 ? combatant.encoreMove : null);
}

// 한쪽이 바뀌면 상대에게 걸려 있던, 그 포켓몬이 주체인 효과도 풀린다.
function releaseOpponent(combatant) {
  combatant.trapped = false;
  combatant.bindTurns = 0;
  combatant.attracted = false;
  combatant.lockedOn = false;
}

export function layOnSpikes(state, key, events) {
  const combatant = state[key];
  if (!state.sides[key].spikes || combatant.types.includes('flying')) return;
  hurt(state, key, combatant.maxHp / 8, 'spikes', events);
  checkFaint(state, key, events);
}

export function switchIn(state, index, events) {
  const incoming = state.party[index];
  resetVolatile(state.player);
  releaseOpponent(state.enemy);
  incoming.participated = true;
  state.active = index;
  state.player = incoming;
  events.push({ kind: 'switch', index, name: incoming.name });
  layOnSpikes(state, 'player', events);
}
