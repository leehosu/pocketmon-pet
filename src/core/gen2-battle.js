// AI-GENERATED: 2세대 전투의 턴 진행. 기술별 효과는 gen2-move-effects, 상태 조작은 gen2-combat-state에 있다.
import { throwPokeBall } from './gen2-capture.js';
import { GOLD_GROWTH } from './data/gold-growth.generated.js';
import { applyStatStage, doesMoveHit } from './gen2-damage.js';
import {
  checkFaint, clearStatus, clone, createCombatant, createSide, fail, forcedMoveKey, heal, hurt,
  interruptMove, layOnSpikes, moveFrom, moveKey, note, opponentOf, randomByte, resetVolatile, selfConfusionDamage,
  switchIn,
} from './gen2-combat-state.js';
import {
  applyMove, copiedMove, copiesMove, isSupportedMove, isSupportedPlayerMove, rawDamage, reachesVanished, targetsSelf,
} from './gen2-move-effects.js';
import { selectEnemyMove } from './gen2-enemy-ai.js';

export { STRUGGLE } from './gen2-combat-state.js';

export const POTION_HEAL = 20;

const PRIORITY = { EFFECT_PROTECT: 3, EFFECT_ENDURE: 3, EFFECT_PRIORITY_HIT: 2, EFFECT_FORCE_SWITCH: 0 };
const CHARGE_EFFECTS = new Set([
  'EFFECT_SOLARBEAM', 'EFFECT_SKULL_BASH', 'EFFECT_SKY_ATTACK', 'EFFECT_RAZOR_WIND', 'EFFECT_FLY',
]);
const SANDSTORM_IMMUNE = ['rock', 'ground', 'steel'];

// party는 교체해 나올 수 있는 아군이다. state.player가 싸우는 포켓몬이고 party[active]와 같다.
export function createGen2Battle({ player, enemy, party = [] }) {
  const lead = { ...createCombatant(player), participated: true };
  return {
    turn: 1,
    winner: null, // 'player' | 'enemy' | 'caught'
    mustSwitch: false,
    active: 0,
    player: lead,
    party: [lead, ...party.map(createCombatant)],
    enemy: createCombatant(enemy),
    weather: null, // { kind: 'sun' | 'rain' | 'sandstorm', turns }
    sides: { player: createSide(), enemy: createSide() },
  };
}

export function isSupportedWildMove(moveOrId) {
  return isSupportedMove(moveFrom(moveOrId));
}

export function isSupportedCompanionMove(moveOrId) {
  return isSupportedPlayerMove(moveFrom(moveOrId));
}

// 이어 가야 하는 기술이 있거나 반동으로 쉬는 턴에는 교체·도구를 쓸 수 없다.
export function isCommitted(combatant) {
  return Boolean(combatant.recharging || combatant.chargingMove || combatant.lockedMove);
}

export function isTrapped(combatant) {
  return combatant.trapped || combatant.bindTurns > 0;
}

function movePriority(move) {
  if (move.constant === 'VITAL_THROW') return 0;
  return PRIORITY[move.effect] ?? 1;
}

function effectiveSpeed(combatant) {
  let speed = applyStatStage(combatant.stats.speed, combatant.stages.speed);
  if (combatant.status === 'paralysis') speed = Math.max(1, Math.floor(speed / 4));
  return speed;
}

function orderActions(state, playerMove, enemyMove, rng) {
  const playerAction = { actor: 'player', target: 'enemy', move: playerMove };
  const enemyAction = { actor: 'enemy', target: 'player', move: enemyMove };
  const priorityDiff = movePriority(playerMove) - movePriority(enemyMove);
  if (priorityDiff !== 0) return priorityDiff > 0 ? [playerAction, enemyAction] : [enemyAction, playerAction];
  const speedDiff = effectiveSpeed(state.player) - effectiveSpeed(state.enemy);
  if (speedDiff !== 0) return speedDiff > 0 ? [playerAction, enemyAction] : [enemyAction, playerAction];
  return randomByte(rng) < 128 ? [playerAction, enemyAction] : [enemyAction, playerAction];
}

function pushMoveEvent(events, actor, move) {
  events.push({
    kind: 'move', actor, moveId: move.id, moveSlug: move.slug || null, move: move.constant,
  });
}

// 원작 CheckTurn 순서: 반동 → 잠듦 → 얼음 → 풀죽음 → 혼란 → 헤롱헤롱 → 마비
function canAct(state, actorKey, move, rng, events) {
  const actor = state[actorKey];
  const unable = (reason) => {
    events.push({ kind: 'unable', actor: actorKey, reason });
    interruptMove(actor);
    return false;
  };
  if (actor.recharging) {
    actor.recharging = false;
    return unable('recharge');
  }
  if (actor.status === 'sleep') {
    actor.sleepTurns -= 1;
    if (actor.sleepTurns > 0) return unable('sleep');
    clearStatus(state, actorKey, events);
  }
  if (actor.status === 'freeze') {
    if (!['EFFECT_FLAME_WHEEL', 'EFFECT_SACRED_FIRE'].includes(move.effect)) return unable('freeze');
    clearStatus(state, actorKey, events);
  }
  if (actor.flinched) return unable('flinch');
  if (actor.confusionTurns > 0) {
    actor.confusionTurns -= 1;
    if (actor.confusionTurns === 0) {
      events.push({ kind: 'status-cleared', target: actorKey, status: 'confusion' });
    } else if (randomByte(rng) < 128) {
      hurt(state, actorKey, selfConfusionDamage(actor, rng), 'confusion', events);
      interruptMove(actor);
      checkFaint(state, actorKey, events);
      return false;
    }
  }
  if (actor.attracted && randomByte(rng) < 128) return unable('attract');
  if (actor.status === 'paralysis' && randomByte(rng) < 63) return unable('paralysis');
  return true;
}

// 두 턴 기술의 첫 턴이면 모으기만 하고 true를 돌려준다.
function startsCharging(state, actorKey, move, events) {
  const actor = state[actorKey];
  if (!CHARGE_EFFECTS.has(move.effect)) return false;
  if (actor.chargingMove === moveKey(move)) {
    actor.chargingMove = null;
    actor.vanished = null;
    return false;
  }
  if (move.effect === 'EFFECT_SOLARBEAM' && state.weather?.kind === 'sun') return false;
  actor.chargingMove = moveKey(move);
  if (move.effect === 'EFFECT_FLY') actor.vanished = move.constant === 'DIG' ? 'ground' : 'air';
  events.push({ kind: 'charge', actor: actorKey, moveSlug: move.slug || null, moveId: move.id });
  if (move.effect === 'EFFECT_SKULL_BASH') {
    actor.stages.defense = Math.min(6, actor.stages.defense + 1);
    events.push({ kind: 'stat', target: actorKey, stat: 'defense', change: 1, amount: 1 });
  }
  return true;
}

function accuracyByte(state, actor, target, move) {
  if (move.effect === 'EFFECT_THUNDER' && state.weather?.kind === 'sun') return 127;
  if (move.effect === 'EFFECT_OHKO') return actor.level < target.level ? 0 : Math.min(255, move.accuracyByte + (actor.level - target.level) * 2);
  return move.accuracyByte;
}

function hits(state, actor, target, move, rng) {
  if (targetsSelf(move)) return true;
  const lockedOn = target.lockedOn;
  target.lockedOn = false;
  if (target.vanished && !reachesVanished(move, target.vanished)) return false;
  return doesMoveHit({
    accuracyByte: accuracyByte(state, actor, target, move),
    randomByte: randomByte(rng),
    accuracyStage: actor.stages.accuracy,
    evasionStage: target.identified ? Math.min(0, target.stages.evasion) : target.stages.evasion,
    alwaysHits: lockedOn || move.effect === 'EFFECT_ALWAYS_HIT'
      || (move.effect === 'EFFECT_THUNDER' && state.weather?.kind === 'rain'),
  });
}

function missed(state, action, move, events) {
  const actor = state[action.actor];
  actor.furyCutterCount = 0;
  actor.rolloutCount = 0;
  if (move.effect === 'EFFECT_ROLLOUT') actor.lockedMove = null;
  events.push({ kind: 'miss', actor: action.actor, target: action.target });
  if (move.effect === 'EFFECT_JUMP_KICK') {
    const { damage } = rawDamage(state, {
      actor, target: state[action.target], targetKey: action.target, move, power: move.power,
    }, { roll: 236, critical: false });
    if (damage > 0) hurt(state, action.actor, damage / 8, 'crash', events);
  }
  if (move.effect === 'EFFECT_SELFDESTRUCT') actor.hp = 0;
  checkFaint(state, action.actor, events);
}

function executeAction(state, action, moved, rng, events) {
  const actor = state[action.actor];
  const target = state[action.target];
  let { move } = action;
  actor.destinyBond = false;
  if (!canAct(state, action.actor, move, rng, events)) return;
  if (move.effect !== 'EFFECT_FURY_CUTTER') actor.furyCutterCount = 0;
  if (!['EFFECT_PROTECT', 'EFFECT_ENDURE'].includes(move.effect)) actor.protectCount = 0;
  if (move.effect !== 'EFFECT_RAGE') Object.assign(actor, { raging: false, rageCount: 0 });
  pushMoveEvent(events, action.actor, move);
  const continues = actor.chargingMove || actor.lockedMove;
  if (!continues) move.used = (move.used || 0) + 1;

  if (copiesMove(move)) {
    const called = copiedMove(move, target, rng);
    actor.lastMove = { key: moveKey(move), id: move.id };
    if (!called) {
      fail(events, action.actor, 'copy');
      return;
    }
    move = called;
    pushMoveEvent(events, action.actor, move);
  } else {
    actor.lastMove = { key: moveKey(move), id: move.id };
  }
  if (startsCharging(state, action.actor, move, events)) return;
  if (target.protecting && !targetsSelf(move)) {
    note(events, 'protected', action.target);
    interruptMove(actor);
    return;
  }
  if (!hits(state, actor, target, move, rng)) {
    missed(state, action, move, events);
    return;
  }
  applyMove({
    state,
    actor,
    target,
    actorKey: action.actor,
    targetKey: action.target,
    move,
    targetMoved: moved.has(action.target),
    rng,
    events,
  });
}

function applyResidual(state, key, rng, events) {
  const combatant = state[key];
  const { maxHp } = combatant;
  const drains = [
    [combatant.status === 'burn', maxHp / 8, 'burn'],
    [combatant.status === 'poison' && !combatant.toxicCount, maxHp / 8, 'poison'],
    [combatant.status === 'poison' && combatant.toxicCount > 0, (maxHp * combatant.toxicCount) / 16, 'toxic'],
    [combatant.seeded, maxHp / 8, 'leech-seed'],
    [combatant.cursed, maxHp / 4, 'curse'],
    [combatant.bindTurns > 0, maxHp / 16, 'bind'],
    [state.weather?.kind === 'sandstorm' && !combatant.vanished
      && !combatant.types.some((type) => SANDSTORM_IMMUNE.includes(type)), maxHp / 8, 'sandstorm'],
  ];
  for (const [active, amount, cause] of drains) {
    if (!active || combatant.hp <= 0) continue;
    const drained = hurt(state, key, amount, cause, events);
    const other = state[opponentOf(key)];
    if (cause === 'leech-seed' && other.hp > 0 && other.hp < other.maxHp) {
      heal(state, opponentOf(key), drained, 'leech-seed', events);
    }
  }
  if (combatant.toxicCount > 0) combatant.toxicCount = Math.min(15, combatant.toxicCount + 1);

  const { futureSight } = state.sides[key];
  if (futureSight) {
    futureSight.turns -= 1;
    if (futureSight.turns === 0) {
      state.sides[key].futureSight = null;
      if (combatant.hp > 0) {
        note(events, 'future-sight-hit', key);
        hurt(state, key, futureSight.damage, 'future-sight', events);
      }
    }
  }
  if (combatant.status === 'freeze' && combatant.hp > 0 && randomByte(rng) < 25) clearStatus(state, key, events);
  if (combatant.hp <= 0) checkFaint(state, key, events);
}

function countDown(state, key, events) {
  const combatant = state[key];
  Object.assign(combatant, { flinched: false, protecting: false, enduring: false });
  if (combatant.bindTurns > 0) combatant.bindTurns -= 1;
  if (combatant.encoreTurns > 0) {
    combatant.encoreTurns -= 1;
    if (combatant.encoreTurns === 0) note(events, 'encore-end', key);
  }
  for (const screen of ['reflect', 'lightScreen', 'safeguard']) {
    if (state.sides[key][screen] === 0) continue;
    state.sides[key][screen] -= 1;
    if (state.sides[key][screen] === 0) events.push({ kind: 'screen-cleared', target: key, screen });
  }
}

function tickEndOfTurn(state, rng, events) {
  for (const key of ['player', 'enemy']) if (!state.winner) applyResidual(state, key, rng, events);
  for (const key of ['player', 'enemy']) countDown(state, key, events);
  if (!state.weather) return;
  state.weather.turns -= 1;
  if (state.weather.turns === 0) {
    note(events, `weather-${state.weather.kind}-end`, 'player');
    state.weather = null;
  }
}

function selectedPlayerMove(state, selected) {
  const { player } = state;
  const forced = forcedMoveKey(player);
  return (forced && player.moves.find((move) => moveKey(move) === forced))
    || player.moves.find((move) => move.slug === selected || move.id === Number(selected)) || null;
}

function usePotion(state, index, events) {
  const target = state.party[index];
  const amount = Math.min(POTION_HEAL, target.maxHp - target.hp);
  target.hp += amount;
  events.push({ kind: 'item', item: 'potion', name: target.name });
  events.push({
    kind: 'heal', target: index === state.active ? 'player' : 'party', index, amount, hp: target.hp, cause: 'potion',
  });
}

function throwBall(state, rng, events) {
  const { speciesId, hp, maxHp, status } = state.enemy;
  const { catchRate } = GOLD_GROWTH[speciesId];
  const { caught, shakes } = throwPokeBall({ hp, maxHp, status, catchRate }, () => randomByte(rng));
  events.push({ kind: 'ball' });
  for (let shake = 1; shake <= shakes; shake += 1) events.push({ kind: 'shake', shake });
  events.push(caught ? { kind: 'caught' } : { kind: 'escape', shakes });
  if (caught) state.winner = 'caught';
}

function moveActions(state, selectedMove, rng) {
  const playerMove = selectedPlayerMove(state, selectedMove);
  if (!playerMove) throw new Error(`Move is not available: ${selectedMove}`);
  return orderActions(state, playerMove, selectEnemyMove(state, rng), rng);
}

// action: { type:'move', move } | { type:'switch', index } | { type:'potion', index } | { type:'ball' }
// 교체·도구의 허용 여부는 battleActionError로 먼저 확인한다.
export function resolveGen2Action(inputState, action, rng = Math.random) {
  const state = clone(inputState);
  const events = [];
  if (state.winner) return { state, events };
  state.party[state.active] = state.player;

  if (state.mustSwitch) {
    state.mustSwitch = false;
    switchIn(state, action.index, events);
  } else {
    let actions;
    const moved = new Set();
    if (action.type === 'move') {
      actions = moveActions(state, action.move, rng);
    } else {
      if (action.type === 'switch') switchIn(state, action.index, events);
      else if (action.type === 'potion') usePotion(state, action.index, events);
      else throwBall(state, rng, events);
      moved.add('player');
      actions = state.winner || state.mustSwitch
        ? [] : [{ actor: 'enemy', target: 'player', move: selectEnemyMove(state, rng) }];
    }
    for (const next of actions) {
      if (state.winner || state.mustSwitch) break;
      executeAction(state, next, moved, rng, events);
      moved.add(next.actor);
    }
    if (!state.winner) tickEndOfTurn(state, rng, events);
  }

  state.party[state.active] = state.player;
  if (!state.winner) state.turn += 1;
  return { state, events };
}

export function resolveGen2Turn(inputState, selectedMove, rng = Math.random) {
  return resolveGen2Action(inputState, { type: 'move', move: selectedMove }, rng);
}

// 트레이너가 다음 포켓몬을 내면 서 있는 아군은 모두 회복하고, 쓰러진 아군은 쓰러진 채로 둔다.
// 상대의 반동으로 함께 쓰러져 아무도 남지 않았을 때만 마지막 포켓몬을 되살려 이어 간다.
export function advanceGen2Opponent(inputState, enemy) {
  const state = clone(inputState);
  state.party[state.active] = state.player;
  if (state.party.every(({ hp }) => hp <= 0)) state.player.hp = 1;
  for (const member of state.party) {
    resetVolatile(member);
    if (member.hp <= 0) continue;
    Object.assign(member, { hp: member.maxHp, status: null, sleepTurns: 0 });
  }
  state.sides.player.spikes = false; // 회복 규칙과 어긋나지 않게 교체 피해도 함께 걷는다
  if (state.player.hp <= 0) switchIn(state, state.party.findIndex(({ hp }) => hp > 0), []);
  state.sides.player.futureSight = null;
  state.sides.enemy.futureSight = null;
  Object.assign(state, { turn: state.turn + 1, winner: null, mustSwitch: false, enemy: createCombatant(enemy) });
  layOnSpikes(state, 'enemy', []);
  return state;
}
