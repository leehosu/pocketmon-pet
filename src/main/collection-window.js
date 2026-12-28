// AI-GENERATED: 스토리, 파티·박스, 도감, 가방을 보여주고 정리하는 창.
import { BrowserWindow } from 'electron';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  COMPANION_LIMIT, ITEMS, STORAGE_LIMIT, boxPokemon, evolutionFor, evolvePokemon, experienceForLevel,
  levelForExperience, moveToBox, moveToParty, movesForLevel, partyPokemon, pokedexEntries, releasePokemon, speciesName,
} from '../core/collection.js';
import { getGen2Species } from '../core/gen2-data.js';
import { partnerBattleMoves } from '../core/gsc-moves.js';
import { currentChallenge, isChampion, storySteps } from '../core/league.js';
import { dataDir } from '../core/paths.js';
import { dexLine } from '../core/pokeapi.js';
import { xpForLevel } from '../core/xp-engine.js';
import { cachePokemonSprites, cachedPokemonSprite } from './wild-service.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const WIDTH = 460;
const HEIGHT = 600;

function progress(xp, floor, ceiling) {
  return Math.max(0, Math.min(1, (xp - floor) / (ceiling - floor)));
}

export function createCollectionWindow({
  getState, updateCollection, partnerSprite, trainerCallError, callTrainer,
}) {
  let win = null;

  function spriteFor(speciesId) {
    const { species } = getState();
    const stage = dexLine(species).indexOf(speciesId);
    return stage >= 0 ? partnerSprite(species, stage) : cachedPokemonSprite(dataDir(), speciesId);
  }

  function partnerView(state) {
    const stage = state.stage || 0;
    const speciesId = dexLine(state.species)[stage];
    return {
      partner: true,
      name: speciesName(speciesId),
      level: state.level,
      progress: progress(state.xp, xpForLevel(state.level), xpForLevel(state.level + 1)),
      types: getGen2Species(speciesId).types,
      moves: partnerBattleMoves(state.species, stage).map(({ name }) => name),
      sprite: spriteFor(speciesId),
    };
  }

  function companionView(pokemon) {
    const { id, speciesId, xp } = pokemon;
    const level = levelForExperience(speciesId, xp);
    const evolution = evolutionFor(pokemon);
    return {
      id,
      name: speciesName(speciesId),
      level,
      progress: progress(xp, experienceForLevel(speciesId, level), experienceForLevel(speciesId, level + 1)),
      types: getGen2Species(speciesId).types,
      moves: movesForLevel(speciesId, level).map(({ name }) => name),
      sprite: spriteFor(speciesId),
      evolution: evolution && { name: speciesName(evolution.to), level: evolution.level, ready: evolution.ready },
    };
  }

  function storyView(state) {
    const current = currentChallenge(state);
    return {
      champion: isChampion(state),
      level: state.level,
      callError: current && trainerCallError(),
      steps: storySteps(state).map(({ challenge, status, missing }) => ({
        id: challenge.id,
        name: challenge.name,
        role: challenge.role,
        kind: challenge.kind,
        requiredLevel: challenge.requiredLevel,
        teamSize: challenge.team.length,
        badgeName: challenge.badgeName,
        status,
        missing,
      })),
    };
  }

  function view(notice = null) {
    const state = getState();
    const { collection } = state;
    return {
      notice,
      story: storyView(state),
      party: [...(state.hatched ? [partnerView(state)] : []), ...partyPokemon(collection).map(companionView)],
      partyFull: collection.party.length >= COMPANION_LIMIT,
      box: boxPokemon(collection).map(companionView),
      stored: collection.pokemon.length,
      storageLimit: STORAGE_LIMIT,
      dex: pokedexEntries(state).map(({ speciesId, status }) => ({
        speciesId,
        status,
        name: status === 'unknown' ? null : speciesName(speciesId),
        sprite: status === 'unknown' ? null : spriteFor(speciesId),
      })),
      bag: Object.entries(ITEMS).map(([item, { name, xpPerItem }]) => (
        { item, name, xpPerItem, count: collection.bag[item] }
      )),
      dailyXp: state.dailyXp,
    };
  }

  function refresh(notice) {
    if (win && !win.isDestroyed()) win.webContents.send('collection-state', view(notice));
  }

  function open() {
    if (win && !win.isDestroyed()) {
      win.show();
      return;
    }
    win = new BrowserWindow({
      width: WIDTH, height: HEIGHT, minWidth: 380, minHeight: 420,
      title: '스토리·포켓몬·도감·가방', backgroundColor: '#f8f8f0', fullscreenable: false,
      webPreferences: {
        preload: join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false,
      },
    });
    win.loadFile(join(__dirname, '../renderer/collection-window.html'));
    win.webContents.once('did-finish-load', () => refresh());
    win.on('closed', () => { win = null; });
  }

  // 진화 뒤 모습을 못 받으면 빈 그림이 되므로 스프라이트를 확보한 뒤에만 진화시킨다.
  async function evolve(id) {
    const target = getState().collection.pokemon.find((entry) => entry.id === id);
    const evolution = target && evolutionFor(target);
    if (!evolution?.ready) return;
    try {
      await cachePokemonSprites({ cacheDir: dataDir(), speciesId: evolution.to });
    } catch {
      refresh('진화한 모습을 받지 못했다. 네트워크를 확인하고 다시 시도하자.');
      return;
    }
    updateCollection(evolvePokemon(getState().collection, id));
    refresh(`${speciesName(target.speciesId)}의 진화 결과: ${speciesName(evolution.to)}!`);
  }

  function handle({ type, id }) {
    const { collection } = getState();
    if (type === 'to-party') updateCollection(moveToParty(collection, id));
    else if (type === 'to-box') updateCollection(moveToBox(collection, id));
    else if (type === 'release') updateCollection(releasePokemon(collection, id));
    else if (type === 'evolve') evolve(id);
    else if (type === 'call-trainer') refresh(callTrainer());
  }

  return {
    open,
    refresh: () => refresh(),
    register: (ipcMain) => ipcMain.on('pkmn:collection-action', (_e, action) => handle(action)),
  };
}
