// AI-GENERATED: 야생·동료 포켓몬의 스프라이트와 울음소리를 원자적으로 캐시한다.
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  backSpriteUrl,
  cryUrl,
  spriteUrl,
} from '../core/pokeapi.js';
import { speciesName } from '../core/collection.js';
import { wildMoveIds } from '../core/wild-catalog.js';

function atomicWrite(file, data) {
  const temp = `${file}.download`;
  writeFileSync(temp, data);
  renameSync(temp, file);
}

async function ensureAsset(url, file, fetchImpl) {
  if (existsSync(file)) return;
  const response = await fetchImpl(url);
  if (!response.ok) throw new Error(`Asset ${response.status}`);
  try {
    atomicWrite(file, Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    try { unlinkSync(`${file}.download`); } catch { /* ignore */ }
    throw error;
  }
}

function dataUrl(file, mime) {
  return `data:${mime};base64,${readFileSync(file).toString('base64')}`;
}

// 이름과 기술은 내장 표에서 정하고, 스프라이트와 울음소리만 받아 캐시한다.
export async function prepareWildPokemon({ cacheDir, speciesId, level, fetchImpl = globalThis.fetch }) {
  const dir = join(cacheDir, 'wild');
  mkdirSync(dir, { recursive: true });
  const spriteFile = join(dir, `${speciesId}.png`);
  const cryFile = join(dir, `${speciesId}.ogg`);
  await ensureAsset(spriteUrl(speciesId), spriteFile, fetchImpl);
  try { await ensureAsset(cryUrl(speciesId), cryFile, fetchImpl); } catch { /* 울음소리는 선택 사항 */ }
  return {
    speciesId,
    level,
    name: speciesName(speciesId),
    moveIds: wildMoveIds(speciesId, level),
    sprite: dataUrl(spriteFile, 'image/png'),
    cry: existsSync(cryFile) ? dataUrl(cryFile, 'audio/ogg') : null,
  };
}

// 포획한 포켓몬이 전투·도감에서 쓸 정면·후면 스프라이트를 캐시한다. 있으면 받지 않는다.
export async function cachePokemonSprites({ cacheDir, speciesId, fetchImpl = globalThis.fetch }) {
  const dir = join(cacheDir, 'wild');
  mkdirSync(dir, { recursive: true });
  await Promise.all([
    ensureAsset(spriteUrl(speciesId), join(dir, `${speciesId}.png`), fetchImpl),
    ensureAsset(backSpriteUrl(speciesId), join(dir, `${speciesId}_back.png`), fetchImpl),
  ]);
}

export function cachedPokemonSprite(cacheDir, speciesId, { back = false } = {}) {
  const file = join(cacheDir, 'wild', `${speciesId}${back ? '_back' : ''}.png`);
  return existsSync(file) ? dataUrl(file, 'image/png') : null;
}
