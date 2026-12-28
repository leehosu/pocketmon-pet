import { describe, expect, it } from 'vitest';
import {
  COMPANION_LIMIT, addCaughtPokemon, awardExperience, boxPokemon, changeItem, evolutionFor, evolvePokemon,
  experienceForLevel, itemsForDailyXp, levelForExperience, moveToBox, moveToParty, movesForLevel,
  normalizeCollection, partyPokemon, pokedexEntries, releasePokemon,
} from '../src/core/collection.js';
import { GOLD_GROWTH } from '../src/core/data/gold-growth.generated.js';
import { getGen2MoveById } from '../src/core/gen2-data.js';
import { defaultState } from '../src/core/store.js';
import { tick } from '../src/main/orchestrator.js';

const dvs = { attack: 8, defense: 8, speed: 8, special: 8 };
const catchMany = (count) => Array.from({ length: count }).reduce((collection, _, index) => (
  addCaughtPokemon(collection, { id: `p${index}`, speciesId: 16, level: 5, dvs, now: 1 })
), normalizeCollection());

describe('collection storage', () => {
  it('fills the party first and sends the rest to the box', () => {
    const collection = catchMany(COMPANION_LIMIT + 1);
    expect(partyPokemon(collection)).toHaveLength(COMPANION_LIMIT);
    expect(boxPokemon(collection).map(({ id }) => id)).toEqual(['p5']);
    expect(moveToParty(collection, 'p5')).toBe(collection); // 가득 찬 파티에는 못 넣는다
    const swapped = moveToParty(moveToBox(collection, 'p0'), 'p5');
    expect(swapped.party).toEqual(['p1', 'p2', 'p3', 'p4', 'p5']);
  });

  it('removes a released Pokémon from both the party and storage', () => {
    const collection = releasePokemon(catchMany(2), 'p0');
    expect(collection.pokemon.map(({ id }) => id)).toEqual(['p1']);
    expect(collection.party).toEqual(['p1']);
  });

  it('gives old saves a starter bag but keeps a bag that was used up', () => {
    expect(normalizeCollection(undefined).bag).toEqual({ 'poke-ball': 5, potion: 3 });
    expect(normalizeCollection({ bag: { 'poke-ball': 0, potion: 0 } }).bag).toEqual({ 'poke-ball': 0, potion: 0 });
  });

  it('drops broken entries and dangling party ids', () => {
    const collection = normalizeCollection({
      pokemon: [{ id: 'ok', speciesId: 16 }, { id: 'bad', speciesId: 9999 }, null], party: ['ok', 'ghost', 'ok'],
    });
    expect(collection.pokemon.map(({ id }) => id)).toEqual(['ok']);
    expect(collection.party).toEqual(['ok']);
  });

  it('caps items at 99 and never goes below zero', () => {
    const collection = normalizeCollection();
    expect(changeItem(collection, 'potion', 500).bag.potion).toBe(99);
    expect(changeItem(collection, 'potion', -500).bag.potion).toBe(0);
  });
});

describe('growth', () => {
  it('round-trips levels on every growth curve', () => {
    for (const speciesId of [16, 19, 167, 95, 102]) {
      for (const level of [1, 2, 5, 14, 50, 100]) {
        expect(levelForExperience(speciesId, experienceForLevel(speciesId, level)), `${speciesId}@${level}`).toBe(level);
      }
    }
  });

  it('evolves only at the original level and keeps moves learned before evolving', () => {
    let collection = addCaughtPokemon(normalizeCollection(), { id: 'c', speciesId: 10, level: 6, dvs });
    expect(evolvePokemon(collection, 'c')).toBe(collection);
    collection = awardExperience(collection, ['c'], experienceForLevel(10, 7), [16]);
    expect(evolutionFor(collection.pokemon[0]).ready).toBe(true);
    collection = evolvePokemon(collection, 'c');
    expect(collection.pokemon[0].speciesId).toBe(11);
    expect(collection.caught).toEqual([10, 11]);
    expect(movesForLevel(11, 7).map(({ slug }) => slug)).toContain('tackle');
  });

  it('gives every obtainable Pokémon a usable attack at any level', () => {
    const state = { ...defaultState(), hatched: false };
    for (const { speciesId } of pokedexEntries(state)) {
      for (let level = 2; level <= 100; level += 1) {
        const moves = movesForLevel(speciesId, level);
        const attacks = moves.some(({ id }) => getGen2MoveById(id).power > 0);
        expect(attacks, `${GOLD_GROWTH[speciesId].name} Lv.${level}`).toBe(true);
      }
    }
  });
});

describe('items from coding', () => {
  it('counts only thresholds crossed by this gain', () => {
    expect(itemsForDailyXp(0, 249)).toEqual({});
    expect(itemsForDailyXp(249, 250)).toEqual({ 'poke-ball': 1 });
    expect(itemsForDailyXp(740, 1010)).toEqual({ 'poke-ball': 2, potion: 1 });
  });

  it('starts counting again on a new day', () => {
    const state = { ...defaultState(), dailyDate: '2026-08-16', dailyXp: 1900 };
    const { state: next, changes } = tick({
      state,
      readEvents: () => [],
      readSessionEvents: () => [{ id: 's', kind: 'tokens', tokens: 300_000, ts: 1 }],
      today: '2026-08-17',
    });
    expect(changes.items).toEqual({ 'poke-ball': 1 });
    expect(next.collection.bag['poke-ball']).toBe(state.collection.bag['poke-ball'] + 1);
  });
});

describe('pokedex', () => {
  it('lists only obtainable species and counts the partner line up to its stage', () => {
    const state = { ...defaultState(), hatched: true, species: 'fire', stage: 1 };
    state.collection = { ...state.collection, seen: [16, 154] };
    const status = Object.fromEntries(pokedexEntries(state).map((entry) => [entry.speciesId, entry.status]));
    expect(status).toMatchObject({ 155: 'caught', 156: 'caught', 157: 'unknown', 16: 'seen', 19: 'unknown' });
    expect(status[154]).toBeUndefined(); // 다른 파트너 계열은 만나도 얻을 수 없다
    expect(status[152]).toBeUndefined(); // 다른 파트너 계열은 얻을 수 없다
  });
});
