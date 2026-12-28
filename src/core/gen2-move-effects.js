// AI-GENERATED: pokegold 기술 효과(EFFECT_*)별 동작. 표에 있는 효과만 전투에서 쓸 수 있다.
import { getGen2MoveById, isHighCriticalMove } from './gen2-data.js';
import { GEN2_MOVES } from './data/gen2-data.generated.js';
import { GOLD_MOVE_NAMES } from './data/gold-growth.generated.js';
import {
  applyStatStage, calculateGen2Damage, isCriticalHit, isPhysicalType, typeEffectiveness,
} from './gen2-damage.js';
import {
  applyConfusion, applyMajorStatus, canReceiveStatus, changeStage, checkFaint, clearStatus, fail, hasStandingAlly,
  heal, hurt, note, randomByte, switchIn,
} from './gen2-combat-state.js';

const SCREEN_TURNS = 5;
const WEATHER_TURNS = 5;
const WEATHER = { EFFECT_SUNNY_DAY: 'sun', EFFECT_RAIN_DANCE: 'rain', EFFECT_SANDSTORM: 'sandstorm' };
const SCREENS = { EFFECT_REFLECT: 'reflect', EFFECT_LIGHT_SCREEN: 'lightScreen', EFFECT_SAFEGUARD: 'safeguard' };

// 능력 단계만 바꾸는 기술: [대상, 능력, 변화량]
export const STAGE_MOVES = Object.freeze({
  EFFECT_ATTACK_UP: ['self', 'attack', 1],
  EFFECT_ATTACK_UP_2: ['self', 'attack', 2],
  EFFECT_DEFENSE_UP: ['self', 'defense', 1],
  EFFECT_DEFENSE_UP_2: ['self', 'defense', 2],
  EFFECT_DEFENSE_CURL: ['self', 'defense', 1],
  EFFECT_SPEED_UP_2: ['self', 'speed', 2],
  EFFECT_SP_ATK_UP: ['self', 'specialAttack', 1],
  EFFECT_SP_DEF_UP_2: ['self', 'specialDefense', 2],
  EFFECT_EVASION_UP: ['self', 'evasion', 1],
  EFFECT_ATTACK_DOWN: ['target', 'attack', -1],
  EFFECT_ATTACK_DOWN_2: ['target', 'attack', -2],
  EFFECT_DEFENSE_DOWN: ['target', 'defense', -1],
  EFFECT_DEFENSE_DOWN_2: ['target', 'defense', -2],
  EFFECT_SPEED_DOWN: ['target', 'speed', -1],
  EFFECT_SPEED_DOWN_2: ['target', 'speed', -2],
  EFFECT_ACCURACY_DOWN: ['target', 'accuracy', -1],
  EFFECT_EVASION_DOWN: ['target', 'evasion', -1],
});

function stageMove(effect) {
  return ({ state, actorKey, targetKey, actor, target, events }) => {
    const [who, stat, amount] = STAGE_MOVES[effect];
    if (who === 'target' && target.mist) {
      fail(events, targetKey, 'mist');
      return;
    }
    changeStage(state, who === 'self' ? actorKey : targetKey, stat, amount, events);
    if (effect === 'EFFECT_DEFENSE_CURL') actor.curled = true;
  };
}

const inflict = (status) => ({ state, targetKey, events, rng }) => applyMajorStatus(state, targetKey, status, events, rng);

function raiseScreen({ state, actorKey, move, events }) {
  const screen = SCREENS[move.effect];
  if (state.sides[actorKey][screen] > 0) {
    fail(events, actorKey, 'screen');
    return;
  }
  state.sides[actorKey][screen] = SCREEN_TURNS;
  events.push({ kind: 'screen', target: actorKey, screen, turns: SCREEN_TURNS });
}

function setWeather({ state, actorKey, move, events }) {
  const kind = WEATHER[move.effect];
  if (state.weather?.kind === kind) {
    fail(events, actorKey, 'weather');
    return;
  }
  state.weather = { kind, turns: WEATHER_TURNS };
  note(events, `weather-${kind}`, actorKey);
}

function sunlightHeal({ state, actorKey, actor, events }) {
  const ratio = { sun: 1, rain: 1 / 4, sandstorm: 1 / 4 }[state.weather?.kind] ?? 1 / 2;
  heal(state, actorKey, actor.maxHp * ratio, 'synthesis', events);
}

function recover({ state, actorKey, actor, move, events }) {
  if (move.constant !== 'REST') {
    heal(state, actorKey, actor.maxHp / 2, 'recover', events);
    return;
  }
  if (!heal(state, actorKey, actor.maxHp, 'rest', events)) return;
  actor.status = 'sleep';
  actor.sleepTurns = 3; // 두 턴을 쉬고 세 번째 턴에 깬다
  actor.toxicCount = 0;
  events.push({ kind: 'status', target: actorKey, status: 'sleep' });
}

function guard(flag) {
  return ({ actor, actorKey, targetMoved, events, rng }) => {
    const success = !targetMoved && randomByte(rng) < 255 >> actor.protectCount;
    if (!success) {
      actor.protectCount = 0;
      fail(events, actorKey, 'protect');
      return;
    }
    actor.protectCount = Math.min(8, actor.protectCount + 1);
    actor[flag] = true;
    note(events, flag, actorKey);
  };
}

function raiseFlag(owner, flag, isBlocked = () => false) {
  return (context) => {
    const { events } = context;
    const key = owner === 'actor' ? context.actorKey : context.targetKey;
    if (context[owner][flag] || isBlocked(context)) {
      fail(events, key, flag);
      return;
    }
    context[owner][flag] = true;
    note(events, flag, key);
  };
}

export const cannotAttract = ({ actor, target }) => !actor.gender || !target.gender || actor.gender === target.gender;
const grassTarget = ({ target }) => target.types.includes('grass');

function curse(context) {
  const { state, actor, target, actorKey, targetKey, events } = context;
  if (!actor.types.includes('ghost')) {
    changeStage(state, actorKey, 'speed', -1, events);
    changeStage(state, actorKey, 'attack', 1, events);
    changeStage(state, actorKey, 'defense', 1, events);
    return;
  }
  if (target.cursed) {
    fail(events, targetKey, 'cursed');
    return;
  }
  target.cursed = true;
  hurt(state, actorKey, actor.maxHp / 2, 'curse-cost', events);
  note(events, 'cursed', targetKey);
}

function encore({ target, targetKey, events, rng }) {
  if (!target.lastMove || target.encoreTurns > 0 || !target.moves.some((move) => (move.slug || move.id) === target.lastMove.key)) {
    fail(events, targetKey, 'encore');
    return;
  }
  target.encoreMove = target.lastMove.key;
  target.encoreTurns = (randomByte(rng) & 3) + 3;
  note(events, 'encore', targetKey);
}

function transform({ actor, target, actorKey, events }) {
  actor.types = target.types.slice();
  actor.stats = { ...target.stats, hp: actor.stats.hp };
  actor.stages = { ...target.stages };
  actor.moves = target.moves.map((move) => ({ ...move, used: 0 }));
  note(events, 'transform', actorKey);
}

function forceSwitch({ state, targetKey, events, rng }) {
  if (targetKey !== 'player' || !hasStandingAlly(state)) {
    fail(events, targetKey, 'force-switch');
    return;
  }
  const choices = state.party.map((member, index) => ({ member, index }))
    .filter(({ member, index }) => index !== state.active && member.hp > 0);
  note(events, 'force-switch', targetKey);
  switchIn(state, choices[randomByte(rng) % choices.length].index, events);
}

const BOOSTS = ['attack', 'defense', 'speed', 'specialAttack', 'specialDefense'];

const STATUS_EFFECTS = {
  ...Object.fromEntries(Object.keys(STAGE_MOVES).map((effect) => [effect, stageMove(effect)])),
  ...Object.fromEntries(Object.keys(SCREENS).map((effect) => [effect, raiseScreen])),
  ...Object.fromEntries(Object.keys(WEATHER).map((effect) => [effect, setWeather])),
  EFFECT_POISON: inflict('poison'),
  EFFECT_SLEEP: inflict('sleep'),
  EFFECT_PARALYZE: inflict('paralysis'),
  EFFECT_TOXIC(context) {
    if (inflict('poison')(context)) context.target.toxicCount = 1;
  },
  EFFECT_CONFUSE: ({ state, targetKey, rng, events }) => applyConfusion(state, targetKey, rng, events),
  EFFECT_SWAGGER({ state, targetKey, rng, events }) {
    changeStage(state, targetKey, 'attack', 2, events);
    applyConfusion(state, targetKey, rng, events);
  },
  EFFECT_SYNTHESIS: sunlightHeal,
  EFFECT_MOONLIGHT: sunlightHeal,
  EFFECT_MORNING_SUN: sunlightHeal,
  EFFECT_HEAL: recover,
  EFFECT_PROTECT: guard('protecting'),
  EFFECT_ENDURE: guard('enduring'),
  EFFECT_MIST: raiseFlag('actor', 'mist'),
  EFFECT_FOCUS_ENERGY: raiseFlag('actor', 'focused'),
  EFFECT_DESTINY_BOND: raiseFlag('actor', 'destinyBond'),
  EFFECT_LOCK_ON: raiseFlag('target', 'lockedOn'),
  EFFECT_FORESIGHT: raiseFlag('target', 'identified'),
  EFFECT_MEAN_LOOK: raiseFlag('target', 'trapped'),
  EFFECT_LEECH_SEED: raiseFlag('target', 'seeded', grassTarget),
  EFFECT_ATTRACT: raiseFlag('target', 'attracted', cannotAttract),
  EFFECT_CURSE: curse,
  EFFECT_ENCORE: encore,
  EFFECT_TRANSFORM: transform,
  EFFECT_FORCE_SWITCH: forceSwitch,
  EFFECT_SPIKES({ state, targetKey, events }) {
    if (state.sides[targetKey].spikes) fail(events, targetKey, 'spikes');
    else {
      state.sides[targetKey].spikes = true;
      note(events, 'spikes', targetKey);
    }
  },
  EFFECT_SPLASH: ({ actorKey, events }) => note(events, 'splash', actorKey),
  EFFECT_RESET_STATS({ actor, target, actorKey, events }) {
    for (const combatant of [actor, target]) {
      for (const stat of Object.keys(combatant.stages)) combatant.stages[stat] = 0;
    }
    note(events, 'haze', actorKey);
  },
  EFFECT_PSYCH_UP({ actor, target, actorKey, events }) {
    actor.stages = { ...target.stages };
    note(events, 'psych-up', actorKey);
  },
  EFFECT_BELLY_DRUM({ state, actor, actorKey, events }) {
    if (actor.hp <= actor.maxHp / 2 || actor.stages.attack === 6) {
      fail(events, actorKey, 'belly-drum');
      return;
    }
    hurt(state, actorKey, actor.maxHp / 2, 'belly-drum', events);
    changeStage(state, actorKey, 'attack', 12, events);
  },
  EFFECT_PAIN_SPLIT({ actor, target, actorKey, events }) {
    const shared = Math.floor((actor.hp + target.hp) / 2);
    actor.hp = Math.max(1, Math.min(actor.maxHp, shared));
    target.hp = Math.max(1, Math.min(target.maxHp, shared));
    note(events, 'pain-split', actorKey);
  },
  EFFECT_HEAL_BELL({ state, actorKey, events }) {
    const members = actorKey === 'player' ? state.party : [state.enemy];
    for (const member of members) Object.assign(member, { status: null, sleepTurns: 0, toxicCount: 0 });
    note(events, 'heal-bell', actorKey);
  },
};

// 상대를 겨냥하지 않아 명중 판정·방어·공중날기의 영향을 받지 않는 기술.
const SELF_TARGET = new Set([
  ...Object.entries(STAGE_MOVES).filter(([, [who]]) => who === 'self').map(([effect]) => effect),
  ...Object.keys(SCREENS), ...Object.keys(WEATHER),
  'EFFECT_SYNTHESIS', 'EFFECT_MOONLIGHT', 'EFFECT_MORNING_SUN', 'EFFECT_HEAL', 'EFFECT_PROTECT', 'EFFECT_ENDURE',
  'EFFECT_MIST', 'EFFECT_FOCUS_ENERGY', 'EFFECT_DESTINY_BOND', 'EFFECT_CURSE', 'EFFECT_SPIKES', 'EFFECT_RESET_STATS',
  'EFFECT_PSYCH_UP', 'EFFECT_BELLY_DRUM', 'EFFECT_HEAL_BELL', 'EFFECT_SPLASH',
]);
export const targetsSelf = (move) => SELF_TARGET.has(move.effect);

// 데미지를 준 뒤 확률로 따라오는 효과.
const hitStatus = (status) => ({ state, targetKey, events, rng }) => {
  if (canReceiveStatus(state, targetKey, status)) applyMajorStatus(state, targetKey, status, events, rng);
};
const hitStage = (stat) => ({ state, targetKey, target, events }) => {
  if (!target.mist) changeStage(state, targetKey, stat, -1, events);
};
const boostSelf = (...stats) => ({ state, actorKey, events }) => {
  for (const stat of stats) changeStage(state, actorKey, stat, 1, events);
};
function flinch({ target, targetKey, targetMoved, events }) {
  if (targetMoved) return;
  target.flinched = true;
  events.push({ kind: 'volatile', target: targetKey, status: 'flinch' });
}

const TARGET_SECONDARY = {
  EFFECT_PARALYZE_HIT: hitStatus('paralysis'),
  EFFECT_THUNDER: hitStatus('paralysis'),
  EFFECT_BURN_HIT: hitStatus('burn'),
  EFFECT_FLAME_WHEEL: hitStatus('burn'),
  EFFECT_SACRED_FIRE: hitStatus('burn'),
  EFFECT_FREEZE_HIT: hitStatus('freeze'),
  EFFECT_POISON_HIT: hitStatus('poison'),
  EFFECT_POISON_MULTI_HIT: hitStatus('poison'),
  EFFECT_TRI_ATTACK: (context) => (
    hitStatus(['paralysis', 'freeze', 'burn'][randomByte(context.rng) % 3])(context)
  ),
  EFFECT_CONFUSE_HIT({ state, targetKey, target, events, rng }) {
    if (!target.confusionTurns) applyConfusion(state, targetKey, rng, events);
  },
  EFFECT_FLINCH_HIT: flinch,
  EFFECT_STOMP: flinch,
  EFFECT_TWISTER: flinch,
  EFFECT_ATTACK_DOWN_HIT: hitStage('attack'),
  EFFECT_DEFENSE_DOWN_HIT: hitStage('defense'),
  EFFECT_SPEED_DOWN_HIT: hitStage('speed'),
  EFFECT_SP_DEF_DOWN_HIT: hitStage('specialDefense'),
  EFFECT_ACCURACY_DOWN_HIT: hitStage('accuracy'),
};
const SELF_SECONDARY = {
  EFFECT_ATTACK_UP_HIT: boostSelf('attack'),
  EFFECT_DEFENSE_UP_HIT: boostSelf('defense'),
  EFFECT_ALL_UP_HIT: boostSelf(...BOOSTS),
};

const FLAIL_POWER = [[1 / 48, 200], [1 / 12, 150], [1 / 5, 100], [1 / 3, 80], [2 / 3, 40], [1, 20]];
const MAGNITUDE_POWER = [[13, 10], [38, 30], [89, 50], [166, 70], [217, 90], [242, 110], [256, 150]];
const GROUND_HITS = new Set(['EARTHQUAKE', 'MAGNITUDE', 'FISSURE']);
const AIR_HITS = new Set(['GUST', 'TWISTER', 'THUNDER']);

export function reachesVanished(move, vanished) {
  return (vanished === 'ground' ? GROUND_HITS : AIR_HITS).has(move.constant);
}

function movePower({ actor, target, move, rng }) {
  let { power } = move;
  switch (move.effect) {
    case 'EFFECT_ROLLOUT': power *= 2 ** actor.rolloutCount * (actor.curled ? 2 : 1); break;
    case 'EFFECT_FURY_CUTTER': power = Math.min(160, power * 2 ** actor.furyCutterCount); break;
    case 'EFFECT_REVERSAL': [, power] = FLAIL_POWER.find(([ratio]) => actor.hp / actor.maxHp <= ratio); break;
    case 'EFFECT_MAGNITUDE': {
      const roll = randomByte(rng);
      [, power] = MAGNITUDE_POWER.find(([limit]) => roll < limit);
      break;
    }
    default:
  }
  return target.vanished ? power * 2 : power;
}

function fixedDamage({ actor, target, move, rng }) {
  switch (move.effect) {
    case 'EFFECT_LEVEL_DAMAGE': return actor.level;
    case 'EFFECT_STATIC_DAMAGE': return move.power;
    case 'EFFECT_SUPER_FANG': return Math.max(1, Math.floor(target.hp / 2));
    case 'EFFECT_PSYWAVE': return 1 + Math.floor((randomByte(rng) / 256) * actor.level * 1.5);
    case 'EFFECT_OHKO': return target.hp;
    default: return null;
  }
}

// 꿰뚫어보기는 고스트에게 노말·격투가 통하게 한다.
function defendingTypes(target, move) {
  const ignoresGhost = target.identified && ['normal', 'fighting'].includes(move.type);
  return ignoresGhost ? target.types.filter((type) => type !== 'ghost') : target.types;
}

export function moveEffectiveness(target, move) {
  return move.typeless ? 1 : typeEffectiveness(move.type, defendingTypes(target, move));
}

function weatherFactor(weather, move) {
  if (weather?.kind === 'sun') return { fire: 1.5, water: 0.5 }[move.type] ?? 1;
  if (weather?.kind === 'rain') {
    return move.effect === 'EFFECT_SOLARBEAM' ? 0.5 : ({ water: 1.5, fire: 0.5 }[move.type] ?? 1);
  }
  return 1;
}

function battleStats(state, actor, target, targetKey, move, critical) {
  const physical = isPhysicalType(move.type);
  const attackKey = physical ? 'attack' : 'specialAttack';
  const defenseKey = physical ? 'defense' : 'specialDefense';
  const ignoreStages = critical && actor.stages[attackKey] <= target.stages[defenseKey];
  let attack = ignoreStages ? actor.stats[attackKey] : applyStatStage(actor.stats[attackKey], actor.stages[attackKey]);
  let defense = ignoreStages
    ? target.stats[defenseKey] : applyStatStage(target.stats[defenseKey], target.stages[defenseKey]);
  if (physical && actor.status === 'burn') attack = Math.max(1, Math.floor(attack / 2));
  if (!ignoreStages && state.sides[targetKey][physical ? 'reflect' : 'lightScreen'] > 0) defense *= 2;
  if (move.effect === 'EFFECT_SELFDESTRUCT') defense = Math.max(1, Math.floor(defense / 2));
  return { attack, defense };
}

// 데미지 계산만 한다. 상대 AI의 예상 데미지에도 쓴다.
export function rawDamage(state, { actor, target, targetKey, move, power }, { roll, critical }) {
  const { attack, defense } = battleStats(state, actor, target, targetKey, move, critical);
  const result = calculateGen2Damage({
    level: actor.level,
    power,
    attack,
    defense,
    moveType: move.typeless ? 'typeless' : move.type,
    attackerTypes: move.typeless ? [] : actor.types,
    defenderTypes: move.typeless ? [] : defendingTypes(target, move),
    randomByte: roll,
    critical,
  });
  if (result.damage <= 0) return result;
  const rage = move.effect === 'EFFECT_RAGE' ? actor.rageCount + 1 : 1;
  return { ...result, damage: Math.max(1, Math.floor(result.damage * weatherFactor(state.weather, move) * rage)) };
}

function strike(context) {
  const { state, actor, target, targetKey, move, rng, events } = context;
  const fixed = fixedDamage(context);
  let result;
  if (fixed != null) {
    const effectiveness = moveEffectiveness(target, move);
    // 고정 데미지는 상성 배율을 무시하지만 효과가 없는 타입에는 통하지 않는다.
    result = { damage: effectiveness === 0 ? 0 : fixed, effectiveness: effectiveness && 1, stab: false, critical: false };
  } else {
    const criticalLevel = (isHighCriticalMove(move) ? 2 : 0) + (actor.focused ? 1 : 0);
    const critical = isCriticalHit(criticalLevel, randomByte(rng));
    const power = movePower(context);
    result = rawDamage(state, { actor, target, targetKey, move, power }, {
      roll: Math.max(217, randomByte(rng)), critical,
    });
  }
  if (result.damage <= 0) {
    events.push({ kind: 'no-effect', actor: context.actorKey, target: targetKey, effectiveness: 0 });
    return 0;
  }
  const spared = target.enduring || move.effect === 'EFFECT_FALSE_SWIPE';
  const amount = Math.min(spared ? target.hp - 1 : target.hp, result.damage);
  target.hp -= amount;
  events.push({ kind: 'damage', target: targetKey, amount, hp: target.hp, ...result });
  if (target.enduring && target.hp === 1) note(events, 'endured', targetKey);
  if (move.type === 'fire' && target.status === 'freeze') clearStatus(state, targetKey, events);
  if (target.raging) target.rageCount += 1;
  return amount;
}

function hitCount(move, rng) {
  if (['EFFECT_DOUBLE_HIT', 'EFFECT_POISON_MULTI_HIT'].includes(move.effect)) return 2;
  if (move.effect === 'EFFECT_TRIPLE_KICK') return 3;
  if (move.effect !== 'EFFECT_MULTI_HIT') return 1;
  const roll = randomByte(rng) & 7; // 2·3번이 각 3/8, 4·5번이 각 1/8
  return roll < 3 ? 2 : roll < 6 ? 3 : roll - 2;
}

function afterHit(context, amount) {
  const { state, actor, target, actorKey, targetKey, move, rng, events } = context;
  if (target.hp > 0 && move.effect === 'EFFECT_TRAP_TARGET' && !target.bindTurns) {
    target.bindTurns = (randomByte(rng) & 3) + 2;
    note(events, 'bound', targetKey);
  }
  const chance = move.effectChanceByte > 0 && randomByte(rng) < move.effectChanceByte;
  if (chance && target.hp > 0) TARGET_SECONDARY[move.effect]?.(context);
  if (chance) SELF_SECONDARY[move.effect]?.(context);
  if (move.effect === 'EFFECT_RECOIL_HIT') hurt(state, actorKey, amount / 4, 'recoil', events);
  if (['EFFECT_LEECH_HIT', 'EFFECT_DREAM_EATER'].includes(move.effect) && actor.hp < actor.maxHp) {
    heal(state, actorKey, amount / 2, 'drain', events);
  }
  if (move.effect === 'EFFECT_RAPID_SPIN') {
    actor.seeded = false;
    actor.bindTurns = 0;
    state.sides[actorKey].spikes = false;
  }
  if (move.effect === 'EFFECT_HYPER_BEAM') actor.recharging = true;
}

function continueLock({ state, actor, actorKey, move, rng, events }, hit) {
  if (move.effect === 'EFFECT_ROLLOUT') {
    actor.rolloutCount = hit && actor.rolloutCount < 4 ? actor.rolloutCount + 1 : 0;
    actor.lockedMove = actor.rolloutCount > 0 ? (move.slug || move.id) : null;
  } else if (move.effect === 'EFFECT_RAMPAGE') {
    if (!actor.lockedMove) {
      actor.lockedMove = move.slug || move.id;
      actor.lockedTurns = (randomByte(rng) & 1) + 2;
    }
    actor.lockedTurns -= 1;
    if (actor.lockedTurns > 0) return;
    actor.lockedMove = null;
    if (!actor.confusionTurns) applyConfusion(state, actorKey, rng, events);
  }
}

function attack(context) {
  const { state, actor, target, actorKey, targetKey, move, rng, events } = context;
  if (move.effect === 'EFFECT_DREAM_EATER' && target.status !== 'sleep') {
    fail(events, targetKey, 'dream-eater');
    return;
  }
  if (move.effect === 'EFFECT_FUTURE_SIGHT') {
    if (state.sides[targetKey].futureSight) {
      fail(events, targetKey, 'future-sight');
      return;
    }
    const { damage } = rawDamage(state, {
      actor, target, targetKey, move: { ...move, typeless: true }, power: move.power,
    }, { roll: 236, critical: false });
    state.sides[targetKey].futureSight = { turns: 3, damage };
    note(events, 'future-sight', actorKey);
    return;
  }
  if (move.effect === 'EFFECT_RAGE') actor.raging = true;
  const hits = hitCount(move, rng);
  let total = 0;
  for (let hit = 1; hit <= hits && target.hp > 0; hit += 1) {
    const amount = strike(move.effect === 'EFFECT_TRIPLE_KICK'
      ? { ...context, move: { ...move, power: move.power * hit } } : context);
    if (amount === 0) break;
    total += amount;
  }
  if (hits > 1 && total > 0) events.push({ kind: 'note', code: 'multi-hit', target: targetKey, hits });
  if (total > 0) {
    if (move.effect === 'EFFECT_FURY_CUTTER') actor.furyCutterCount = Math.min(4, actor.furyCutterCount + 1);
    afterHit(context, total);
  }
  continueLock(context, total > 0);
  if (move.effect === 'EFFECT_SELFDESTRUCT') actor.hp = 0;
  if (checkFaint(state, targetKey, events) && target.destinyBond && actor.hp > 0) {
    note(events, 'destiny-bond-hit', actorKey);
    actor.hp = 0;
  }
  checkFaint(state, actorKey, events);
}

const PLAIN_DAMAGE = [
  'NORMAL_HIT', 'PRIORITY_HIT', 'ALWAYS_HIT', 'RECOIL_HIT', 'LEECH_HIT', 'GUST', 'FURY_CUTTER', 'MULTI_HIT', 'DOUBLE_HIT',
  'TRIPLE_KICK', 'ROLLOUT', 'RAMPAGE', 'RAGE', 'LEVEL_DAMAGE', 'STATIC_DAMAGE', 'SUPER_FANG', 'PSYWAVE', 'OHKO', 'REVERSAL',
  'MAGNITUDE', 'EARTHQUAKE', 'DREAM_EATER', 'FUTURE_SIGHT', 'HYPER_BEAM', 'SELFDESTRUCT', 'FALSE_SWIPE', 'PURSUIT', 'PAY_DAY',
  'JUMP_KICK', 'TRAP_TARGET', 'RAPID_SPIN', 'SOLARBEAM', 'SKULL_BASH', 'SKY_ATTACK', 'RAZOR_WIND', 'FLY',
].map((name) => `EFFECT_${name}`);
const DAMAGE_EFFECTS = new Set([...PLAIN_DAMAGE, ...Object.keys(TARGET_SECONDARY), ...Object.keys(SELF_SECONDARY)]);
// 다른 기술을 대신 내는 기술은 턴 진행(gen2-battle)이 먼저 바꿔치기한다.
const COPY_EFFECTS = new Set(['EFFECT_METRONOME', 'EFFECT_MIRROR_MOVE', 'EFFECT_MIMIC']);
// 플레이어가 쓰면 의미가 없거나 기술 메뉴와 어긋나는 효과. 상대만 쓴다.
const ENEMY_ONLY = new Set([
  'EFFECT_TRANSFORM', 'EFFECT_FORCE_SWITCH', 'EFFECT_MEAN_LOOK', 'EFFECT_SPIKES', 'EFFECT_SPLASH',
]);
const MULTI_TURN = new Set([
  'EFFECT_ROLLOUT', 'EFFECT_RAMPAGE', 'EFFECT_SOLARBEAM', 'EFFECT_SKULL_BASH', 'EFFECT_SKY_ATTACK', 'EFFECT_RAZOR_WIND',
  'EFFECT_FLY',
]);

export const dealsDamage = (move) => DAMAGE_EFFECTS.has(move.effect);
export const copiesMove = (move) => COPY_EFFECTS.has(move.effect);

export function isSupportedMove(move) {
  return Boolean(move) && (dealsDamage(move) || copiesMove(move) || Object.hasOwn(STATUS_EFFECTS, move.effect));
}

export function isSupportedPlayerMove(move) {
  return isSupportedMove(move) && !ENEMY_ONLY.has(move.effect);
}

// 불러온 기술은 자기 기술 목록에 없어 여러 턴에 걸친 진행을 이어 갈 수 없으므로 제외한다.
const isCallable = (move) => isSupportedPlayerMove(move) && !copiesMove(move) && !MULTI_TURN.has(move.effect)
  && !['PROTECT', 'DETECT', 'ENDURE', 'DESTINY_BOND', 'STRUGGLE'].includes(move.constant);
const METRONOME_POOL = Object.values(GEN2_MOVES).filter(isCallable);

export function copiedMove(move, target, rng) {
  const called = move.effect === 'EFFECT_METRONOME'
    ? METRONOME_POOL[Math.floor((randomByte(rng) / 256) * METRONOME_POOL.length)]
    : target.lastMove && getGen2MoveById(target.lastMove.id);
  return called && isCallable(called) ? { ...called, slug: GOLD_MOVE_NAMES[called.id].slug } : null;
}

export function applyMove(context) {
  const { move, target, targetKey, events } = context;
  if (dealsDamage(move)) {
    attack(context);
    return;
  }
  if (move.effect === 'EFFECT_PARALYZE' && moveEffectiveness(target, move) === 0) {
    events.push({ kind: 'no-effect', actor: context.actorKey, target: targetKey, effectiveness: 0 });
    return;
  }
  STATUS_EFFECTS[move.effect](context);
  checkFaint(context.state, context.actorKey, events);
}
