import { describe, expect, it } from 'vitest';
import { wildBattleExperience } from '../src/core/gen2-profile.js';
import { applyBattleExperience, partnerWildExperience, xpForLevel, XP_RULES } from '../src/core/xp-engine.js';

describe('wild battle rewards', () => {
  it('uses the Generation II wild experience formula', () => {
    expect(wildBattleExperience(152, 10)).toBe(Math.floor(64 * 10 / 7));
    expect(wildBattleExperience(26, 50)).toBe(Math.floor(122 * 50 / 7));
  });

  it('limits the partner to a twentieth of a level per wild win', () => {
    for (const level of [3, 20, 50]) {
      const wins = (xpForLevel(level + 1) - xpForLevel(level)) / partnerWildExperience(level, 100_000);
      expect(wins).toBeGreaterThanOrEqual(20);
      expect(wins).toBeLessThan(21);
    }
    expect(partnerWildExperience(20, 10)).toBe(10); // 원작 경험치가 더 적으면 그대로
  });

  it('adds battle XP without consuming the agent activity daily cap', () => {
    const state = {
      species: 'electric', stage: 0, level: 1, xp: 0,
      dailyXp: XP_RULES.dailyCap, dailyDate: '2026-08-17', seenIds: [],
    };
    const result = applyBattleExperience(state, 90);
    expect(result.state.xp).toBe(90);
    expect(result.state.dailyXp).toBe(XP_RULES.dailyCap);
    expect(result.changes.xpGained).toBe(90);
  });
});
