import { describe, expect, it } from 'vitest';
import { normalizeCollection, recordWildAppearance } from '../src/core/collection.js';
import { GOLD_GROWTH } from '../src/core/data/gold-growth.generated.js';
import { GOLD_WILD_CATALOG } from '../src/core/data/gold-wild.generated.js';
import { getGen2MoveById } from '../src/core/gen2-data.js';
import { chooseWildEncounter, eligibleWildSpecies, wildMoveIds } from '../src/core/wild-catalog.js';

// 재현 가능한 난수(mulberry32)
function seeded(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function meet(level, count, { period = 'day', caught = [] } = {}) {
  const rng = seeded(level * 1000 + count);
  let collection = { ...normalizeCollection(), caught };
  return Array.from({ length: count }, () => {
    const encounter = chooseWildEncounter({ level, collection }, { rng, period });
    collection = recordWildAppearance(collection, encounter.catalogId);
    return encounter;
  });
}

describe('wild encounters', () => {
  it('keeps every wild level at or just below the partner level', () => {
    for (const level of [1, 2, 5, 14, 30, 50, 100]) {
      for (const encounter of meet(level, 200)) {
        expect(encounter.level).toBeGreaterThanOrEqual(Math.max(2, level - 4));
        expect(encounter.level).toBeLessThanOrEqual(Math.max(2, level));
      }
    }
  });

  it('shows many different species at every stage of the game', () => {
    for (const [level, minimum] of [[5, 20], [15, 35], [30, 40], [50, 40]]) {
      expect(new Set(meet(level, 100).map(({ speciesId }) => speciesId)).size, `Lv.${level}`).toBeGreaterThan(minimum);
    }
  });

  it('never repeats a species within the last five encounters', () => {
    const ids = meet(5, 300).map(({ catalogId }) => catalogId);
    ids.forEach((id, index) => expect(ids.slice(Math.max(0, index - 5), index)).not.toContain(id));
  });

  it('does not show species whose original level is far above the partner', () => {
    const low = eligibleWildSpecies(5, 'day').map(({ id }) => id);
    for (const row of GOLD_WILD_CATALOG) if (row.minLevel > 7) expect(low).not.toContain(row.id);
  });

  it('respects the original time of day', () => {
    expect(eligibleWildSpecies(10, 'day').map(({ id }) => id)).not.toContain(163); // 부우부는 밤에만
    expect(eligibleWildSpecies(10, 'nite').map(({ id }) => id)).toContain(163);
  });

  it('shows evolved forms only from their evolution level', () => {
    for (const { catalogId, speciesId, level } of meet(20, 300)) {
      if (speciesId === catalogId) continue;
      const previous = Object.values(GOLD_GROWTH).find(({ evolution }) => evolution?.to === speciesId);
      expect(level).toBeGreaterThanOrEqual(previous.evolution.level);
    }
  });

  it('meets uncaught species more often than caught ones', () => {
    const everyOther = GOLD_WILD_CATALOG.filter((_, index) => index % 2).map(({ id }) => id);
    const encounters = meet(25, 600, { caught: everyOther });
    const caught = encounters.filter(({ catalogId }) => everyOther.includes(catalogId)).length;
    expect(caught).toBeLessThan(encounters.length / 2);
  });

  it('uses the latest four moves learned by that level', () => {
    expect(wildMoveIds(16, 15).map((id) => getGen2MoveById(id).constant))
      .toEqual(['TACKLE', 'SAND_ATTACK', 'GUST', 'QUICK_ATTACK']);
  });
});
