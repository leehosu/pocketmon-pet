import { describe, expect, it } from 'vitest';
import { battleActionError } from '../src/core/battle-actions.js';
import { battleEventSchedule } from '../src/core/battle-timeline.js';
import { advanceGen2Opponent, createGen2Battle, resolveGen2Action } from '../src/core/gen2-battle.js';
import { finalCatchRate, throwPokeBall } from '../src/core/gen2-capture.js';
import { battleEventText } from '../src/renderer/battle-view.js';
import { battleResultView } from '../src/renderer/battle-result.js';

const dvs = { attack: 8, defense: 8, speed: 8, special: 8 };
const mid = () => 0.5;
const kinds = (events) => events.map(({ kind }) => kind);
const enemy = { speciesId: 19, name: '꼬렛', level: 10, dvs, moves: [33] };

function battle(party = [{ speciesId: 16, name: '구구', level: 10, dvs, moves: [{ id: 33, slug: 'tackle' }] }]) {
  return createGen2Battle({
    player: { speciesId: 155, name: '브케인', level: 10, dvs, moves: ['ember', 'smokescreen'] }, enemy, party,
  });
}

describe('switching', () => {
  it('costs the turn, keeps HP, and clears stat changes', () => {
    const start = battle();
    start.player.hp -= 5;
    start.player.stages.attack = -2;
    const { state, events } = resolveGen2Action(start, { type: 'switch', index: 1 }, mid);
    expect(events[0]).toMatchObject({ kind: 'switch', index: 1, name: '구구' });
    expect(events.filter(({ kind }) => kind === 'move').map(({ actor }) => actor)).toEqual(['enemy']);
    expect(state.player.name).toBe('구구');
    expect(state.player.hp).toBeLessThan(state.player.maxHp);
    expect(state.party[0].hp).toBe(start.player.hp);
    expect(state.party[0].stages.attack).toBe(0);
    expect(state.party[1]).toEqual(state.player);
  });

  it('asks for a replacement after a faint and lets it in without a free hit', () => {
    const start = battle();
    start.player.hp = 1;
    start.enemy.stats.speed = 999;
    const fainted = resolveGen2Action(start, { type: 'move', move: 'ember' }, mid).state;
    expect(fainted).toMatchObject({ winner: null, mustSwitch: true });
    expect(battleActionError(fainted, { type: 'ball' }, { bag: { 'poke-ball': 1 } })).toBeTruthy();
    expect(battleActionError(fainted, { type: 'switch', index: 0 }, {})).toBe('싸울 기운이 남아 있지 않다!');
    const { state, events } = resolveGen2Action(fainted, { type: 'switch', index: 1 }, mid);
    expect(kinds(events)).toEqual(['switch']);
    expect(state).toMatchObject({ mustSwitch: false, winner: null, active: 1 });
  });

  it('loses only when the last Pokémon faints', () => {
    const start = battle();
    start.player.hp = 1;
    start.party[1].hp = 0;
    start.enemy.stats.speed = 999;
    expect(resolveGen2Action(start, { type: 'move', move: 'ember' }, mid).state.winner).toBe('enemy');
  });

  it('wins when poison finishes the enemy on the turn the player faints', () => {
    const start = battle();
    start.player.hp = 1;
    start.enemy.stats.speed = 999;
    start.enemy.status = 'poison';
    start.enemy.hp = 1;
    expect(resolveGen2Action(start, { type: 'move', move: 'ember' }, mid).state)
      .toMatchObject({ winner: 'player', mustSwitch: false });
  });
});

describe('next trainer Pokémon', () => {
  it('heals standing allies, leaves fainted ones down, and brings a standing ally in', () => {
    const start = battle();
    start.player.hp = 0;
    start.party[1].hp = 3;
    start.party[1].status = 'poison';
    const next = advanceGen2Opponent({ ...start, winner: 'player' }, enemy);
    expect(next.party[0].hp).toBe(0);
    expect(next).toMatchObject({ active: 1, winner: null });
    expect(next.player).toMatchObject({ hp: next.player.maxHp, status: null });
  });

  it('revives the last Pokémon when nobody is left standing', () => {
    const start = battle([]);
    start.player.hp = 0;
    const next = advanceGen2Opponent({ ...start, winner: 'player' }, enemy);
    expect(next.player.hp).toBe(next.player.maxHp);
  });
});

describe('items', () => {
  it('heals a benched Pokémon without exceeding max HP and still gives the enemy its turn', () => {
    const start = battle();
    start.party[1].hp = start.party[1].maxHp - 3;
    const { state, events } = resolveGen2Action(start, { type: 'potion', index: 1 }, mid);
    expect(state.party[1].hp).toBe(state.party[1].maxHp);
    expect(events.slice(0, 2)).toMatchObject([{ kind: 'item' }, { kind: 'heal', target: 'party', amount: 3 }]);
    expect(events.some(({ kind, actor }) => kind === 'move' && actor === 'enemy')).toBe(true);
  });

  it('explains why an item cannot be used', () => {
    const start = battle();
    const bag = { 'poke-ball': 1, potion: 1 };
    const error = (action, context) => battleActionError(start, action, { battleKind: 'wild', bag, ...context });
    expect(error({ type: 'ball' })).toBe(null);
    expect(error({ type: 'ball' }, { battleKind: 'trainer' })).toBeTruthy();
    expect(error({ type: 'ball' }, { storageFull: true })).toBeTruthy();
    expect(error({ type: 'ball' }, { bag: { 'poke-ball': 0 } })).toBeTruthy();
    expect(error({ type: 'potion', index: 0 })).toBeTruthy(); // HP가 가득하다
    expect(error({ type: 'nonsense' })).toBeTruthy();
  });
});

describe('capture', () => {
  it('follows the Gold catch formula', () => {
    const full = { hp: 30, maxHp: 30, catchRate: 255, status: null };
    expect(finalCatchRate(full)).toBe(85); // (90-60)*255/90
    expect(finalCatchRate({ ...full, hp: 1 })).toBe(249);
    expect(finalCatchRate({ ...full, status: 'freeze' })).toBe(95);
    expect(finalCatchRate({ ...full, status: 'poison' })).toBe(85); // 원작 버그: 독은 보너스가 없다
    expect(finalCatchRate({ ...full, catchRate: 1 })).toBe(1);
  });

  it('catches at the threshold and shakes at most three times otherwise', () => {
    const target = { hp: 30, maxHp: 30, catchRate: 255, status: null };
    const rolls = (...bytes) => () => bytes.shift();
    expect(throwPokeBall(target, rolls(85))).toEqual({ caught: true, shakes: 3 });
    expect(throwPokeBall(target, rolls(86, 255))).toEqual({ caught: false, shakes: 0 });
    expect(throwPokeBall(target, rolls(86, 0, 0, 0, 0))).toEqual({ caught: false, shakes: 3 });
  });

  it('ends the battle on a catch and lets the enemy attack after an escape', () => {
    const caught = resolveGen2Action(battle(), { type: 'ball' }, () => 0);
    expect(caught.state.winner).toBe('caught');
    expect(kinds(caught.events)).toEqual(['ball', 'shake', 'shake', 'shake', 'caught']);
    const escaped = resolveGen2Action(battle(), { type: 'ball' }, () => 0.999);
    expect(escaped.state.winner).toBe(null);
    expect(kinds(escaped.events).slice(0, 3)).toEqual(['ball', 'escape', 'move']);
  });

  it('starts the enemy move only after the ball animation is over', () => {
    const events = [
      { kind: 'ball' }, { kind: 'shake' }, { kind: 'shake' }, { kind: 'shake' }, { kind: 'escape' }, { kind: 'move' },
    ];
    const at = battleEventSchedule(events).map((entry) => entry.at);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(at[5]).toBeGreaterThan(at[4]);
  });

  it('shows a capture as a success, not a defeat', () => {
    const view = battleResultView({
      battle: { winner: 'caught' }, resultChanges: { caughtName: '구구', joinedParty: false },
    });
    expect(view).toMatchObject({ won: true, title: '포획', xpText: '신난다! 구구를 잡았다!' });
  });
});

describe('battle text', () => {
  const names = { playerName: '브케인', enemyName: '꼬렛', playerMoves: [{ slug: 'ember', name: '불꽃세례' }] };
  it('uses Korean names for moves, stats, and blocked turns', () => {
    const text = (event) => battleEventText(event, names);
    expect(text({ kind: 'move', actor: 'enemy', moveId: 33, move: 'TACKLE' })).toBe('꼬렛의 몸통박치기!');
    expect(text({ kind: 'move', actor: 'player', moveSlug: 'ember', moveId: 52 })).toBe('브케인의 불꽃세례!');
    expect(text({ kind: 'stat', target: 'player', stat: 'defense', change: -1 })).toBe('브케인의 방어가 떨어졌다!');
    expect(text({ kind: 'stat', target: 'enemy', stat: 'accuracy', change: 0 })).toBe('꼬렛의 명중률은 더 이상 변하지 않는다!');
    expect(text({ kind: 'unable', actor: 'player', reason: 'paralysis' })).toBe('브케인은 몸이 저려 움직일 수 없다!');
  });
});
