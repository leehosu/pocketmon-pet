// AI-GENERATED: 포획한 포켓몬(파티·박스), 도감, 가방을 순수 데이터로 관리한다.
// 파트너(알에서 부화한 스타터)는 기존 state가 관리하고 항상 파티 선두다.
import { GOLD_GROWTH, GOLD_MOVE_NAMES } from './data/gold-growth.generated.js';
import { GOLD_STORY_WILD_ZONES } from './data/gold-story-wild.generated.js';
import { STRUGGLE, isSupportedWildMove } from './gen2-battle.js';
import { addStatExp, normalizeDvs, normalizeStatExp } from './gen2-stats.js';
import { gen2BattleEffectForMove } from './gsc-moves.js';
import { getGen2MoveById } from './gen2-data.js';
import { dexLine } from './pokeapi.js';

export const COMPANION_LIMIT = 5; // 원작 파티 6칸 중 한 칸은 파트너
export const STORAGE_LIMIT = 280; // 원작 PC 박스 14개 × 20마리
export const ITEM_LIMIT = 99;

export const ITEMS = Object.freeze({
  'poke-ball': Object.freeze({ name: '몬스터볼', xpPerItem: 250 }),
  potion: Object.freeze({ name: '상처약', xpPerItem: 1000 }),
});
const STARTING_BAG = Object.freeze({ 'poke-ball': 5, potion: 3 });
const MAX_LEVEL = 100;

// pokegold data/growth_rates.asm
const GROWTH_CURVES = {
  MEDIUM_FAST: (n) => n ** 3,
  MEDIUM_SLOW: (n) => Math.floor((6 * n ** 3) / 5) - 15 * n ** 2 + 100 * n - 140,
  FAST: (n) => Math.floor((4 * n ** 3) / 5),
  SLOW: (n) => Math.floor((5 * n ** 3) / 4),
};

const PRE_EVOLUTION = new Map(Object.entries(GOLD_GROWTH)
  .filter(([, row]) => row.evolution)
  .map(([id, row]) => [row.evolution.to, { speciesId: Number(id), level: row.evolution.level }]));

export function speciesName(speciesId) {
  return GOLD_GROWTH[speciesId]?.name || `No.${speciesId}`;
}

export function moveName(moveId) {
  return GOLD_MOVE_NAMES[moveId]?.name || null;
}

export function experienceForLevel(speciesId, level) {
  if (level <= 1) return 0;
  return GROWTH_CURVES[GOLD_GROWTH[speciesId].growth](level);
}

export function levelForExperience(speciesId, xp) {
  let level = 1;
  while (level < MAX_LEVEL && xp >= experienceForLevel(speciesId, level + 1)) level += 1;
  return level;
}

// 레벨 기술은 저장하지 않고 매번 계산한다. 진화 전에 배운 기술도 이어받는다.
function learnset(speciesId, level) {
  const previous = PRE_EVOLUTION.get(speciesId);
  const own = GOLD_GROWTH[speciesId].moves.filter(([learnedAt]) => learnedAt <= level);
  return previous ? [...learnset(previous.speciesId, Math.min(level, previous.level)), ...own] : own;
}

export function movesForLevel(speciesId, level) {
  const ids = learnset(speciesId, level)
    .filter(([, id]) => isSupportedWildMove(id))
    .sort((a, b) => a[0] - b[0])
    .map(([, id]) => id);
  const latest = [...new Set(ids.reverse())].slice(0, 4).reverse();
  // 통통코처럼 아직 공격 기술이 없으면 발버둥으로라도 싸울 수 있게 한다(트레이너전은 도망칠 수 없다).
  if (!latest.some((id) => getGen2MoveById(id).power > 0)) latest.splice(3, 1, STRUGGLE.id);
  return latest.map((id) => {
    const { slug, name } = GOLD_MOVE_NAMES[id];
    return { id, slug, name, effect: gen2BattleEffectForMove({ slug, type: getGen2MoveById(id).type }) };
  });
}

function count(value, fallback) {
  const number = Number(value ?? fallback);
  return Number.isFinite(number) ? Math.max(0, Math.min(ITEM_LIMIT, Math.floor(number))) : 0;
}

function normalizePokemon(value) {
  if (!value?.id || !GOLD_GROWTH[value.speciesId]) return null;
  return {
    id: String(value.id),
    speciesId: Number(value.speciesId),
    xp: Math.max(0, Math.floor(Number(value.xp) || 0)),
    dvs: normalizeDvs(value.dvs),
    statExp: normalizeStatExp(value.statExp),
    caughtAt: Number(value.caughtAt) || 0,
  };
}

function normalizeIds(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map(Number).filter((id) => GOLD_GROWTH[id]))];
}

export function normalizeCollection(value) {
  const pokemon = (Array.isArray(value?.pokemon) ? value.pokemon : []).map(normalizePokemon).filter(Boolean);
  const owned = new Set(pokemon.map(({ id }) => id));
  const party = [...new Set(Array.isArray(value?.party) ? value.party : [])]
    .filter((id) => owned.has(id)).slice(0, COMPANION_LIMIT);
  return {
    pokemon,
    party,
    seen: normalizeIds(value?.seen),
    caught: normalizeIds(value?.caught),
    bag: Object.fromEntries(Object.keys(ITEMS).map((item) => (
      [item, count(value?.bag?.[item], STARTING_BAG[item])]
    ))),
  };
}

const withId = (ids, id) => (ids.includes(id) ? ids : [...ids, id]);

export function recordSeen(collection, speciesId) {
  return { ...collection, seen: withId(collection.seen, speciesId) };
}

export function isStorageFull(collection) {
  return collection.pokemon.length >= STORAGE_LIMIT;
}

// 파티에 자리가 있으면 파티로, 없으면 박스로 들어간다(원작과 동일).
export function addCaughtPokemon(collection, { id, speciesId, level, dvs, now = Date.now() }) {
  const caught = normalizePokemon({ id, speciesId, xp: experienceForLevel(speciesId, level), dvs, caughtAt: now });
  const joinsParty = collection.party.length < COMPANION_LIMIT;
  return {
    ...collection,
    pokemon: [...collection.pokemon, caught],
    party: joinsParty ? [...collection.party, caught.id] : collection.party,
    seen: withId(collection.seen, speciesId),
    caught: withId(collection.caught, speciesId),
  };
}

export function partyPokemon(collection) {
  return collection.party.map((id) => collection.pokemon.find((entry) => entry.id === id));
}

export function boxPokemon(collection) {
  return collection.pokemon.filter(({ id }) => !collection.party.includes(id));
}

export function moveToParty(collection, id) {
  const known = collection.pokemon.some((entry) => entry.id === id);
  if (!known || collection.party.length >= COMPANION_LIMIT) return collection;
  return { ...collection, party: withId(collection.party, id) };
}

export function moveToBox(collection, id) {
  return { ...collection, party: collection.party.filter((entry) => entry !== id) };
}

export function releasePokemon(collection, id) {
  return { ...moveToBox(collection, id), pokemon: collection.pokemon.filter((entry) => entry.id !== id) };
}

export function evolutionFor(pokemon) {
  const evolution = GOLD_GROWTH[pokemon.speciesId].evolution;
  if (!evolution) return null;
  return { ...evolution, ready: levelForExperience(pokemon.speciesId, pokemon.xp) >= evolution.level };
}

export function evolvePokemon(collection, id) {
  const target = collection.pokemon.find((entry) => entry.id === id);
  const evolution = target && evolutionFor(target);
  if (!evolution?.ready) return collection;
  return {
    ...collection,
    pokemon: collection.pokemon.map((entry) => (
      entry.id === id ? { ...entry, speciesId: evolution.to } : entry
    )),
    seen: withId(collection.seen, evolution.to),
    caught: withId(collection.caught, evolution.to),
  };
}

export function awardExperience(collection, ids, xp, defeatedSpeciesIds) {
  return {
    ...collection,
    pokemon: collection.pokemon.map((entry) => (ids.includes(entry.id) ? {
      ...entry,
      xp: Math.min(entry.xp + xp, experienceForLevel(entry.speciesId, MAX_LEVEL)),
      statExp: defeatedSpeciesIds.reduce(addStatExp, entry.statExp),
    } : entry)),
  };
}

export function changeItem(collection, item, amount) {
  return { ...collection, bag: { ...collection.bag, [item]: count(collection.bag[item] + amount, 0) } };
}

// 하루 코딩 XP가 문턱을 넘을 때마다 도구를 얻는다. XP에 일일 상한이 있어 도구도 함께 제한된다.
export function itemsForDailyXp(before, after) {
  return Object.fromEntries(Object.entries(ITEMS)
    .map(([item, { xpPerItem }]) => [item, Math.floor(after / xpPerItem) - Math.floor(before / xpPerItem)])
    .filter(([, amount]) => amount > 0));
}

const WILD_SPECIES = [...new Set(Object.values(GOLD_STORY_WILD_ZONES).flat()
  .flatMap(({ periods }) => Object.values(periods).flat())
  .map(({ speciesId }) => speciesId))];

function withEvolutions(speciesId) {
  const evolution = GOLD_GROWTH[speciesId].evolution;
  return evolution ? [speciesId, ...withEvolutions(evolution.to)] : [speciesId];
}

// 도감에는 지금 앱에서 실제로 얻을 수 있는 종만 싣는다(야생종과 레벨 진화형, 내 파트너 계열).
export function pokedexEntries(state) {
  const partnerLine = state.hatched ? dexLine(state.species) : [];
  const partnerCaught = partnerLine.slice(0, (state.stage || 0) + 1);
  const caught = new Set([...state.collection.caught, ...partnerCaught]);
  const seen = new Set(state.collection.seen);
  return [...new Set([...WILD_SPECIES.flatMap(withEvolutions), ...partnerLine])]
    .sort((a, b) => a - b)
    .map((speciesId) => {
      if (caught.has(speciesId)) return { speciesId, status: 'caught' };
      return { speciesId, status: seen.has(speciesId) ? 'seen' : 'unknown' };
    });
}
