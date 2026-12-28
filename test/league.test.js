import { describe, expect, it } from 'vitest';
import { isSupportedWildMove } from '../src/core/gen2-battle.js';
import {
  CHALLENGES, GYMS, currentChallenge, isChampion, missingRequirements, normalizeGymBadges, normalizeStoryProgress,
  readyChallenge, recordChallengeVictory, storySteps, trainerAppearanceDelayMs, trainerBattleExperience,
  TRAINER_MAX_DELAY_MS, TRAINER_MIN_DELAY_MS,
} from '../src/core/league.js';
import { defaultState } from '../src/core/store.js';

const ready = (changes = {}) => ({
  ...defaultState(), hatched: true, species: 'fire', level: 100, battleProfile: { wins: 3 }, ...changes,
});

describe('Johto league', () => {
  it('runs from Falkner to the Champion in order', () => {
    let state = ready();
    const order = [];
    while (currentChallenge(state)) {
      const challenge = readyChallenge(state);
      order.push(challenge.id);
      state = recordChallengeVictory(state, challenge.id);
    }
    expect(order).toEqual([
      'falkner', 'rocket-grunt-1', 'rocket-grunt-2', 'rocket-grunt-3', 'rocket-grunt-4', 'bugsy', 'whitney', 'morty',
      'chuck', 'pryce', 'jasmine', 'clair', 'will', 'koga', 'bruno', 'karen', 'champion',
    ]);
    expect(isChampion(state)).toBe(true);
    expect(state.gymBadges).toEqual(GYMS.map(({ badgeKey }) => badgeKey));
    expect(storySteps(state).every(({ status }) => status === 'cleared')).toBe(true);
  });

  it('uses the original Gold teams with moves the engine can play', () => {
    const team = (id) => CHALLENGES.find((challenge) => challenge.id === id).team;
    expect(team('whitney').map(({ speciesId, level }) => [speciesId, level])).toEqual([[35, 18], [241, 20]]);
    expect(team('champion').map(({ speciesId, level }) => [speciesId, level]))
      .toEqual([[130, 44], [149, 47], [149, 47], [142, 46], [6, 46], [149, 50]]);
    for (const challenge of CHALLENGES) {
      for (const { moveIds = [] } of challenge.team) {
        const missing = moveIds.filter((id) => !isSupportedWildMove(id));
        // 배턴터치(226)는 상대가 도중에 교체하지 않아, 원한(180)은 PP가 줄지 않아 의미가 없다.
        expect(missing.filter((id) => ![180, 226].includes(id)), challenge.id).toEqual([]);
      }
    }
  });

  it('raises the required level step by step', () => {
    const levels = CHALLENGES.map(({ requiredLevel }) => requiredLevel);
    expect(levels).toEqual([...levels].sort((a, b) => a - b));
  });

  it('tells what is missing before a challenge opens', () => {
    const state = ready({ level: 5, battleProfile: { wins: 1 } });
    expect(readyChallenge(state)).toBe(null);
    expect(missingRequirements(state, currentChallenge(state))).toEqual(['Lv.10', '배틀 3승 (현재 1승)']);
    expect(readyChallenge(ready({ level: 10 })).id).toBe('falkner');
  });

  it('ignores a victory over anyone but the current opponent', () => {
    const state = ready();
    expect(recordChallengeVictory(state, 'champion')).toBe(state);
    expect(recordChallengeVictory(state, 'bugsy')).toBe(state);
  });

  it('continues saves made before the league existed', () => {
    const oldProgress = { slowpokeWellGrunts: 4, slowpokeWellCleared: true };
    const cleared = ready({ gymBadges: ['zephyr', 'hive'], storyProgress: normalizeStoryProgress(oldProgress) });
    expect(currentChallenge(cleared).id).toBe('whitney');
    const midway = ready({ gymBadges: ['zephyr'], storyProgress: normalizeStoryProgress({ slowpokeWellGrunts: 2 }) });
    expect(currentChallenge(midway).id).toBe('rocket-grunt-3');
  });

  it('drops unknown or duplicated badges and broken progress', () => {
    expect(normalizeGymBadges(['hive', 'zephyr', 'zephyr', 'fake'])).toEqual(['zephyr', 'hive']);
    expect(normalizeStoryProgress({ slowpokeWellGrunts: 99, leagueWins: -3 })).toEqual({ slowpokeWellGrunts: 4, leagueWins: 0 });
  });

  it('waits two to five minutes and rewards the whole team', () => {
    expect(trainerAppearanceDelayMs(() => 0)).toBe(TRAINER_MIN_DELAY_MS);
    expect(trainerAppearanceDelayMs(() => 0.9999999999)).toBe(TRAINER_MAX_DELAY_MS);
    expect(trainerBattleExperience([{ level: 7 }, { level: 9 }], (_id, level) => level * 10)).toBe(240);
  });
});
