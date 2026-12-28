// AI-GENERATED: 상대가 낼 기술을 고른다. 야생·로켓단은 무작위, 관장급은 통하는 기술을 골라 쓴다.
import {
  STRUGGLE, canReceiveStatus, forcedMoveKey, hasStandingAlly, moveKey, opponentOf, randomByte,
} from './gen2-combat-state.js';
import {
  STAGE_MOVES, cannotAttract, dealsDamage, isSupportedMove, moveEffectiveness, rawDamage,
} from './gen2-move-effects.js';

const STATUS_MOVE_BYTE = 90; // 쓸 만한 변화기가 있을 때 고를 확률 약 35%
const HIT_COUNT = { EFFECT_MULTI_HIT: 3, EFFECT_DOUBLE_HIT: 2, EFFECT_POISON_MULTI_HIT: 2, EFFECT_TRIPLE_KICK: 6 };

function expectedDamage(state, actorKey, move) {
  const targetKey = opponentOf(actorKey);
  const actor = state[actorKey];
  const target = state[targetKey];
  if (move.effect === 'EFFECT_DREAM_EATER' && target.status !== 'sleep') return 0;
  if (move.effect === 'EFFECT_FUTURE_SIGHT' && state.sides[targetKey].futureSight) return 0;
  if (moveEffectiveness(target, move) === 0) return 0;
  const accuracy = move.accuracyByte / 255;
  if (move.effect === 'EFFECT_LEVEL_DAMAGE') return actor.level * accuracy;
  if (move.effect === 'EFFECT_STATIC_DAMAGE') return move.power * accuracy;
  const { damage } = rawDamage(state, { actor, target, targetKey, move, power: move.power }, { roll: 236, critical: false });
  const total = damage * (HIT_COUNT[move.effect] || 1) * accuracy;
  // 반동으로 한 턴을 쉬는 기술은 쓰러뜨릴 수 있을 때만 제값을 한다.
  if (move.effect === 'EFFECT_HYPER_BEAM' && total < target.hp) return total / 2;
  if (move.effect === 'EFFECT_SELFDESTRUCT' && actor.hp > actor.maxHp / 3) return 0;
  return total;
}

// 지금 써도 실패하거나 의미가 없는 변화기를 거른다.
function isUseful(state, actorKey, move) {
  const targetKey = opponentOf(actorKey);
  const actor = state[actorKey];
  const target = state[targetKey];
  const health = actor.hp / actor.maxHp;
  if (STAGE_MOVES[move.effect]) {
    const [who, stat, amount] = STAGE_MOVES[move.effect];
    const stage = (who === 'self' ? actor : target).stages[stat];
    return health > 0.5 && Math.abs(stage + amount) <= 2 && !(who === 'target' && target.mist);
  }
  switch (move.effect) {
    case 'EFFECT_SLEEP': return canReceiveStatus(state, targetKey, 'sleep');
    case 'EFFECT_PARALYZE':
      return canReceiveStatus(state, targetKey, 'paralysis') && moveEffectiveness(target, move) > 0;
    case 'EFFECT_POISON':
    case 'EFFECT_TOXIC': return canReceiveStatus(state, targetKey, 'poison');
    case 'EFFECT_CONFUSE':
    case 'EFFECT_SWAGGER': return target.confusionTurns === 0 && state.sides[targetKey].safeguard === 0;
    case 'EFFECT_ATTRACT': return !target.attracted && !cannotAttract({ actor, target });
    case 'EFFECT_LEECH_SEED': return !target.seeded && !target.types.includes('grass');
    case 'EFFECT_MEAN_LOOK': return !target.trapped && hasStandingAlly(state);
    case 'EFFECT_SPIKES': return !state.sides[targetKey].spikes && hasStandingAlly(state);
    case 'EFFECT_FORCE_SWITCH': return state.sides[targetKey].spikes && hasStandingAlly(state);
    case 'EFFECT_CURSE':
      return actor.types.includes('ghost') ? !target.cursed && health > 0.6 : health > 0.5 && actor.stages.attack < 2;
    case 'EFFECT_HEAL': return health < 0.4;
    case 'EFFECT_SYNTHESIS':
    case 'EFFECT_MOONLIGHT':
    case 'EFFECT_MORNING_SUN': return health < 0.5;
    case 'EFFECT_REFLECT': return state.sides[actorKey].reflect === 0;
    case 'EFFECT_LIGHT_SCREEN': return state.sides[actorKey].lightScreen === 0;
    case 'EFFECT_SAFEGUARD': return state.sides[actorKey].safeguard === 0;
    case 'EFFECT_SUNNY_DAY': return state.weather?.kind !== 'sun';
    case 'EFFECT_RAIN_DANCE': return state.weather?.kind !== 'rain';
    case 'EFFECT_SANDSTORM': return state.weather?.kind !== 'sandstorm';
    case 'EFFECT_PROTECT': return actor.protectCount === 0 && (target.toxicCount > 0 || target.cursed || target.seeded);
    case 'EFFECT_LOCK_ON': return !target.lockedOn;
    case 'EFFECT_FORESIGHT': return !target.identified && (target.types.includes('ghost') || target.stages.evasion > 0);
    case 'EFFECT_DESTINY_BOND': return health < 0.35;
    case 'EFFECT_MIST': return !actor.mist;
    case 'EFFECT_ENCORE': return target.encoreTurns === 0 && Boolean(target.lastMove);
    case 'EFFECT_MIMIC':
    case 'EFFECT_MIRROR_MOVE': return Boolean(target.lastMove);
    case 'EFFECT_METRONOME':
    case 'EFFECT_TRANSFORM': return true;
    default: return false;
  }
}

const pick = (moves, rng) => moves[Math.min(moves.length - 1, Math.floor((Number(rng()) || 0) * moves.length))];

export function selectEnemyMove(state, rng) {
  const { enemy } = state;
  const forced = forcedMoveKey(enemy);
  const forcedMove = forced && enemy.moves.find((move) => moveKey(move) === forced);
  if (forcedMove) return forcedMove;
  const usable = enemy.moves.filter((move) => isSupportedMove(move) && (move.used || 0) < (move.pp ?? Infinity));
  if (!usable.length) return { ...STRUGGLE };
  if (!enemy.smart) return pick(usable, rng);

  const ranked = usable.filter(dealsDamage)
    .map((move) => ({ move, damage: expectedDamage(state, 'enemy', move) }))
    .filter(({ damage }) => damage > 0)
    .sort((a, b) => b.damage - a.damage);
  const status = usable.filter((move) => !dealsDamage(move) && isUseful(state, 'enemy', move));
  const finishes = ranked[0]?.damage >= state.player.hp;
  if (status.length && !finishes && (!ranked.length || randomByte(rng) < STATUS_MOVE_BYTE)) return pick(status, rng);
  return ranked[0]?.move || pick(usable, rng);
}
