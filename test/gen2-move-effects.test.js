import { describe, expect, it } from 'vitest';
import { battleActionError } from '../src/core/battle-actions.js';
import { movesForLevel } from '../src/core/collection.js';
import { GEN2_MOVES } from '../src/core/data/gen2-data.generated.js';
import { GOLD_GROWTH } from '../src/core/data/gold-growth.generated.js';
import { createGen2Battle, isSupportedWildMove, resolveGen2Action } from '../src/core/gen2-battle.js';
import { selectEnemyMove } from '../src/core/gen2-enemy-ai.js';
import { CHALLENGES } from '../src/core/league.js';
import { battleEventText } from '../src/renderer/battle-view.js';

const dvs = { attack: 8, defense: 8, speed: 8, special: 8 };
const id = (constant) => Object.values(GEN2_MOVES).find((move) => move.constant === constant).id;
const sequence = (...values) => () => (values.length > 1 ? values.shift() : values[0]);

function battle({ moves = ['TACKLE'], enemyMoves = ['SPLASH'], species = 143, enemy = 143, level = 40, party = [], smart } = {}) {
  const mon = (speciesId, name, list) => ({ speciesId, name, level, dvs, moves: list.map((move) => ({ id: id(move) })) });
  return createGen2Battle({
    player: mon(species, '아군', moves),
    enemy: { ...mon(enemy, '상대', enemyMoves), smart },
    party: party.map((speciesId, index) => mon(speciesId, `동료${index}`, ['TACKLE'])),
  });
}
const use = (state, move, rng = () => 0.5) => resolveGen2Action(state, { type: 'move', move: id(move) }, rng);
const codes = (events) => events.filter(({ kind }) => kind === 'note').map(({ code }) => code);

describe('every supported move', () => {
  it('plays from both sides without breaking the state or the battle text', () => {
    const supported = Object.values(GEN2_MOVES).filter((move) => isSupportedWildMove(move.id));
    expect(supported.length).toBeGreaterThan(200);
    let seed = 1;
    const rng = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (const move of supported) {
      for (const side of ['player', 'enemy']) {
        let state = battle({
          [side === 'player' ? 'moves' : 'enemyMoves']: [move.constant, 'TACKLE'],
          [side === 'player' ? 'enemyMoves' : 'moves']: ['TACKLE', 'GROWL'],
          party: [16, 74],
        });
        for (let turn = 0; turn < 8 && !state.winner; turn += 1) {
          const action = state.mustSwitch
            ? { type: 'switch', index: state.party.findIndex(({ hp }, index) => hp > 0 && index !== state.active) }
            : { type: 'move', move: state.player.moves[0].id };
          const result = resolveGen2Action(state, action, rng);
          state = result.state;
          for (const event of result.events) {
            const text = battleEventText(event, { playerName: '아군', enemyName: '상대', playerMoves: [] });
            expect(String(text), `${move.constant} ${JSON.stringify(event)}`).not.toMatch(/undefined|NaN|\{/);
          }
          for (const member of [...state.party, state.enemy]) {
            expect(Number.isInteger(member.hp) && member.hp >= 0 && member.hp <= member.maxHp, move.constant).toBe(true);
          }
        }
      }
    }
  });

  it('gives companions at least one attack at every level', () => {
    for (const speciesId of Object.keys(GOLD_GROWTH).map(Number)) {
      for (const level of [2, 10, 25, 50, 100]) {
        const moves = movesForLevel(speciesId, level);
        expect(moves.length <= 4 && moves.some((move) => GEN2_MOVES[move.id].power > 0), `${speciesId}@${level}`).toBe(true);
      }
    }
  });
});

describe('league move effects', () => {
  it('puts a Pokémon to sleep, skips its turns, then wakes it', () => {
    let { state } = use(battle({ moves: ['HYPNOSIS', 'TACKLE'], enemyMoves: ['TACKLE'] }), 'HYPNOSIS', () => 0);
    expect(state.enemy.status).toBe('sleep');
    let turns = 0;
    while (state.enemy.status === 'sleep' && turns < 10) {
      const result = use(state, 'TACKLE');
      state = result.state;
      turns += 1;
    }
    expect(turns).toBeLessThanOrEqual(7);
  });

  it('doubles Rollout and locks the user in until it ends', () => {
    let state = battle({ moves: ['ROLLOUT', 'TACKLE'] });
    const amounts = [];
    for (let turn = 0; turn < 3; turn += 1) {
      const result = use(state, turn ? 'TACKLE' : 'ROLLOUT', () => 0.3);
      state = result.state;
      amounts.push(result.events.find(({ kind, target }) => kind === 'damage' && target === 'enemy').amount);
    }
    expect(amounts[1]).toBeGreaterThan(amounts[0] * 1.5);
    expect(amounts[2]).toBeGreaterThan(amounts[1] * 1.5);
    expect(battleActionError(state, { type: 'potion', index: 0 }, { bag: { potion: 1 } })).toBeTruthy();
  });

  it('makes Hyper Beam rest a turn', () => {
    const first = use(battle({ moves: ['HYPER_BEAM'] }), 'HYPER_BEAM', () => 0.3);
    const second = use(first.state, 'HYPER_BEAM', () => 0.3);
    expect(second.events).toContainEqual({ kind: 'unable', actor: 'player', reason: 'recharge' });
  });

  it('blocks an attack with Protect', () => {
    const { state, events } = use(battle({ moves: ['PROTECT'], enemyMoves: ['TACKLE'] }), 'PROTECT', () => 0.3);
    expect(codes(events)).toEqual(['protecting', 'protected']);
    expect(state.player.hp).toBe(state.player.maxHp);
  });

  it('makes toxic damage grow every turn', () => {
    let state = battle({ moves: ['TOXIC', 'SPLASH'], enemyMoves: ['SPLASH'] });
    const amounts = [];
    for (let turn = 0; turn < 3; turn += 1) {
      const result = use(state, turn ? 'SPLASH' : 'TOXIC', () => 0.3);
      state = result.state;
      amounts.push(result.events.find(({ cause }) => cause === 'toxic').amount);
    }
    expect(amounts[1]).toBeGreaterThan(amounts[0]);
    expect(amounts[2]).toBeGreaterThan(amounts[1]);
  });

  it('halves physical damage behind Reflect', () => {
    const hit = (state) => use(state, 'TACKLE', () => 0.5).events.find(({ kind }) => kind === 'damage').amount;
    const open = battle();
    const guarded = battle();
    guarded.sides.enemy.reflect = 3;
    expect(hit(guarded)).toBeLessThan(hit(open) * 0.65);
  });

  it('keeps a trapped Pokémon from switching until it faints', () => {
    const { state } = use(battle({ enemyMoves: ['MEAN_LOOK'], party: [16] }), 'TACKLE');
    expect(battleActionError(state, { type: 'switch', index: 1 }, {})).toBeTruthy();
    expect(battleActionError({ ...state, mustSwitch: true, player: { ...state.player, hp: 0 } }, { type: 'switch', index: 1 }, {})).toBe(null);
  });

  it('drags out another ally with Roar', () => {
    const { state, events } = use(battle({ enemyMoves: ['ROAR'], party: [16] }), 'TACKLE', () => 0.3);
    expect(events.some(({ kind }) => kind === 'switch')).toBe(true);
    expect(state.active).toBe(1);
  });

  it('takes the attacker down with Destiny Bond', () => {
    const start = battle({ enemyMoves: ['DESTINY_BOND'], enemy: 101, species: 143, party: [16] });
    start.enemy.hp = 1;
    const { state, events } = use(start, 'TACKLE', () => 0.3);
    expect(codes(events)).toContain('destiny-bond-hit');
    expect(state).toMatchObject({ winner: 'player', mustSwitch: false });
    expect(state.player.hp).toBe(0);
  });

  it('lands Future Sight two turns later', () => {
    let { state } = use(battle({ moves: ['FUTURE_SIGHT', 'SPLASH'], enemyMoves: ['SPLASH'] }), 'FUTURE_SIGHT', () => 0.3);
    expect(state.enemy.hp).toBe(state.enemy.maxHp);
    state = use(state, 'SPLASH').state;
    expect(state.enemy.hp).toBe(state.enemy.maxHp);
    expect(use(state, 'SPLASH').state.enemy.hp).toBeLessThan(state.enemy.maxHp);
  });

  it('needs opposite genders for Attract', () => {
    const genderless = battle({ moves: ['ATTRACT'], enemy: 81 });
    expect(use(genderless, 'ATTRACT').events.some(({ kind }) => kind === 'failed')).toBe(true);
  });
});

describe('gym leader AI', () => {
  it('prefers a move that works over one that has no effect', () => {
    const state = battle({ enemyMoves: ['EARTHQUAKE', 'ROCK_SLIDE'], species: 16, smart: true });
    for (let roll = 0; roll < 1; roll += 0.1) expect(selectEnemyMove(state, () => roll).constant).toBe('ROCK_SLIDE');
  });

  it('does not repeat a status move that is already in effect', () => {
    const state = battle({ enemyMoves: ['HYPNOSIS', 'TACKLE'], smart: true });
    state.player.status = 'sleep';
    for (let roll = 0; roll < 1; roll += 0.1) expect(selectEnemyMove(state, () => roll).constant).toBe('TACKLE');
  });

  it('only gym leaders and the league play smart', () => {
    expect(CHALLENGES.filter(({ smart }) => !smart).map(({ kind }) => kind)).toEqual(['rocket', 'rocket', 'rocket', 'rocket']);
  });
});
