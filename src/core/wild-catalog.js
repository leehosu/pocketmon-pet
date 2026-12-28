// AI-GENERATED: 내 레벨에 맞는 야생 포켓몬을 Gold 출현 카탈로그에서 고른다.
import { GOLD_GROWTH } from './data/gold-growth.generated.js';
import { GOLD_WILD_CATALOG } from './data/gold-wild.generated.js';
import { goldTimePeriod, normalizeGoldTimePeriod } from './gold-time.js';
import { isSupportedWildMove } from './gen2-battle.js';

const LEVEL_ABOVE = 2; // 원작 최저 레벨이 내 레벨보다 이만큼 높은 종까지 미리 나온다
const LEVEL_BELOW = 4;
const MIN_WILD_LEVEL = 2;
const OUTGROWN_SPAN = 12; // 원작 최고 레벨을 지난 종은 이 간격마다 절반, 1/3…로 드물어진다
const UNCAUGHT_BOOST = 2;

function unitRandom(rng) {
  const value = Number(rng());
  return Math.max(0, Math.min(0.999999999, Number.isFinite(value) ? value : 0));
}

function weightedPick(rows, weightOf, rng) {
  const weights = rows.map(weightOf);
  let cursor = unitRandom(rng) * weights.reduce((sum, weight) => sum + weight, 0);
  for (let index = 0; index < rows.length; index += 1) {
    cursor -= weights[index];
    if (cursor < 0) return rows[index];
  }
  return rows.at(-1);
}

// 원작 확률(1~70%)을 그대로 쓰면 희귀종은 사실상 못 만난다. 제곱근으로 차이를 줄인다.
function encounterWeight(row, level, caught) {
  const outgrown = Math.max(0, level - row.maxLevel);
  return Math.sqrt(row.rarity) / (1 + outgrown / OUTGROWN_SPAN) * (caught.has(row.id) ? 1 : UNCAUGHT_BOOST);
}

// 진화 레벨을 넘긴 야생은 반반 확률로 진화한 모습이다.
function grownSpecies(speciesId, level, rng) {
  const { evolution } = GOLD_GROWTH[speciesId];
  if (!evolution || level < evolution.level || unitRandom(rng) < 0.5) return speciesId;
  return grownSpecies(evolution.to, level, rng);
}

export function eligibleWildSpecies(level, period, recent = []) {
  const eligible = GOLD_WILD_CATALOG.filter((row) => row.minLevel <= level + LEVEL_ABOVE && row.periods.includes(period));
  const fresh = eligible.filter(({ id }) => !recent.includes(id));
  return fresh.length ? fresh : eligible;
}

export function chooseWildEncounter(state, options = {}) {
  const rng = options.rng || Math.random;
  const period = normalizeGoldTimePeriod(options.period) || goldTimePeriod(options.now);
  const partnerLevel = Math.max(1, Math.floor(Number(state.level) || 1));
  const caught = new Set(state.collection.caught);
  const row = weightedPick(
    eligibleWildSpecies(partnerLevel, period, state.collection.recentWild),
    (entry) => encounterWeight(entry, partnerLevel, caught),
    rng,
  );
  const lowest = Math.max(MIN_WILD_LEVEL, partnerLevel - LEVEL_BELOW);
  const level = lowest + Math.floor(unitRandom(rng) * (Math.max(lowest, partnerLevel) - lowest + 1));
  return { catalogId: row.id, speciesId: grownSpecies(row.id, level, rng), level, period };
}

// 원작처럼 그 레벨까지 배운 기술 중 마지막 네 개를 쓴다. 엔진에 없는 효과는 뺀다.
export function wildMoveIds(speciesId, level) {
  const learned = GOLD_GROWTH[speciesId].moves.filter(([learnedAt]) => learnedAt <= level)
    .sort((a, b) => a[0] - b[0]).map(([, id]) => id);
  return [...new Set(learned.reverse())].slice(0, 4).reverse().filter((id) => isSupportedWildMove(id));
}
