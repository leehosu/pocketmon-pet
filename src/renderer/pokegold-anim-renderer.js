// AI-GENERATED: draws only original pret/pokegold tiles and palettes.
import {
  POKEGOLD_OAM_SETS,
  POKEGOLD_PALETTES,
  POKEGOLD_SOURCE,
} from './pokegold-anim-data.js';
import { signed8 } from './pokegold-object-engine.js';

const USER_ANCHOR = Object.freeze({ x: 48, y: 84 });
const TARGET_ANCHOR = Object.freeze({ x: 136, y: 56 });
const TARGET_DISTANCE_RATIO = 0.42;
const tintedSheets = new Map();
let sheetsPromise = null;

function loadImage(source) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Failed to load pokegold asset: ${source}`));
    image.src = source;
  });
}

export function loadPokegoldAssets() {
  if (!sheetsPromise) {
    sheetsPromise = Promise.all(POKEGOLD_SOURCE.assets.map(async (name) => [
      name,
      await loadImage(new URL(`./assets/battle-anims/${name}.png`, import.meta.url).href),
    ])).then((entries) => Object.fromEntries(entries));
  }
  return sheetsPromise;
}

function colorIndex(red) {
  if (red > 212) return 0;
  if (red > 127) return 1;
  if (red > 42) return 2;
  return 3;
}

function paletteMap(mode, phase) {
  if (!phase) return [0, 1, 2, 3];
  if (mode === 'mid') return [0, 2, 1, 3];
  if (mode === 'gray-yellow') return [0, 0, 1, 2];
  return [0, 1, 2, 3];
}

function tintedSheet(sheets, name, paletteName, mode, phase) {
  const key = `${name}:${paletteName}:${mode}:${phase}`;
  if (tintedSheets.has(key)) return tintedSheets.get(key);
  const image = sheets[name];
  const palette = POKEGOLD_PALETTES[paletteName];
  if (!image || !palette) throw new Error(`Missing pokegold render resource: ${name}/${paletteName}`);
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.imageSmoothingEnabled = false;
  context.drawImage(image, 0, 0);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  const mapping = paletteMap(mode, phase);
  for (let offset = 0; offset < pixels.data.length; offset += 4) {
    const sourceIndex = colorIndex(pixels.data[offset]);
    const mappedIndex = mapping[sourceIndex];
    const color = palette[mappedIndex];
    if (!color || mappedIndex === 0) {
      pixels.data[offset + 3] = 0;
      continue;
    }
    pixels.data[offset] = parseInt(color.slice(1, 3), 16);
    pixels.data[offset + 1] = parseInt(color.slice(3, 5), 16);
    pixels.data[offset + 2] = parseInt(color.slice(5, 7), 16);
    pixels.data[offset + 3] = 255;
  }
  context.putImageData(pixels, 0, 0);
  tintedSheets.set(key, canvas);
  return canvas;
}

function clampedIntegerScale(shortSide, divisor, maximum) {
  return Math.max(2, Math.min(maximum, Math.floor(shortSide / divisor)));
}

export function pokegoldLayout(width, height) {
  const shortSide = Math.min(width, height);
  const coordinateScale = shortSide * TARGET_DISTANCE_RATIO / (TARGET_ANCHOR.x - USER_ANCHOR.x);
  return {
    coordinateScale,
    effectScale: clampedIntegerScale(shortSide, 180, 5),
    pokemonScale: clampedIntegerScale(shortSide, 240, 3),
    user: { x: width / 2, y: height / 2 },
    target: {
      x: width / 2 + (TARGET_ANCHOR.x - USER_ANCHOR.x) * coordinateScale,
      y: height / 2 + (TARGET_ANCHOR.y - USER_ANCHOR.y) * coordinateScale,
    },
  };
}

// AI-GENERATED: 컴팩트 배틀 DOM의 실제 아군·적 스프라이트 중심에 기술 좌표를 맞춘다.
export function pokegoldBattleLayout(width, height, reverse = false) {
  const inset = 12;
  const stageWidth = Math.max(1, width - inset * 2);
  const stageHeight = Math.max(1, height - inset * 2);
  const player = {
    x: inset + stageWidth * (0.05 + 0.38 / 2),
    y: inset + stageHeight * (0.25 + 0.35 / 2),
  };
  const enemy = {
    x: inset + stageWidth * (0.58 + 0.34 / 2),
    y: inset + stageHeight * (0.02 + 0.34 / 2),
  };
  const user = reverse ? enemy : player;
  const target = reverse ? player : enemy;
  const shortSide = Math.min(width, height);

  return {
    coordinateScaleX: (target.x - user.x) / (TARGET_ANCHOR.x - USER_ANCHOR.x),
    coordinateScaleY: (target.y - user.y) / (TARGET_ANCHOR.y - USER_ANCHOR.y),
    effectScale: clampedIntegerScale(shortSide, 180, 5),
    pokemonScale: clampedIntegerScale(shortSide, 240, 3),
    user,
    target,
  };
}

// 원작 화면은 두 포켓몬 사이가 88px뿐이라 통째로 늘리면 할퀴기 같은 근접 연출까지 벌어진다.
// 쓰는 쪽·맞는 쪽 주변은 원래 크기로 두고, 이 x 구간을 지나는 동안만 실제 거리를 이동시킨다.
const FLIGHT = Object.freeze({ startX: 64, endX: 104 });
const FLIGHT_BY_EFFECT = Object.freeze({
  // 쓰는 쪽을 넓게 감싸고 돌다가 날아가므로 출발선을 뒤로 민다.
  gsc_flame_wheel: Object.freeze({ startX: 80, endX: 104 }),
  gsc_razor_leaf: Object.freeze({ startX: 80, endX: 104 }),
  // 천사는 날아가지 않고 처음부터 상대 옆에 나타난다.
  gsc_sweet_kiss: Object.freeze({ startX: 0, endX: 1 }),
});

// target이 없으면 쓰는 쪽 자리에서만 재생한다(자신에게 쓰는 기술).
export function pokegoldAimedLayout(width, height, effect, user, target = null) {
  return {
    flight: target && (FLIGHT_BY_EFFECT[effect] || FLIGHT),
    mirror: Boolean(target && target.x < user.x),
    effectScale: clampedIntegerScale(Math.min(width, height), 180, 5),
    user,
    target: target || user,
  };
}

function aimedPoint(x, y, { user, target, flight, mirror, effectScale }) {
  const progress = flight
    ? Math.max(0, Math.min(1, (x - flight.startX) / (flight.endX - flight.startX))) : 0;
  const along = (from, to) => from + (to - from) * progress;
  const offsetX = (x - along(USER_ANCHOR.x, TARGET_ANCHOR.x)) * effectScale;
  const offsetY = (y - along(USER_ANCHOR.y, TARGET_ANCHOR.y)) * effectScale;
  return {
    x: Math.round(along(user.x, target.x) + (mirror ? -offsetX : offsetX)),
    y: Math.round(along(user.y, target.y) + offsetY),
  };
}

export function nativeToScreen(x, y, layout) {
  if ('flight' in layout) return aimedPoint(x, y, layout);
  return {
    x: Math.round(layout.user.x + (x - USER_ANCHOR.x)
      * (layout.coordinateScaleX ?? layout.coordinateScale)),
    y: Math.round(layout.user.y + (y - USER_ANCHOR.y)
      * (layout.coordinateScaleY ?? layout.coordinateScale)),
  };
}

function ensurePokemonLayer(renderer, size) {
  if (!renderer.pokemonLayer) renderer.pokemonLayer = document.createElement('canvas');
  if (renderer.pokemonLayer.width !== size || renderer.pokemonLayer.height !== size) {
    renderer.pokemonLayer.width = size;
    renderer.pokemonLayer.height = size;
  }
  return renderer.pokemonLayer;
}

function drawPokemon(renderer, context, state, pokemonSprite, layout) {
  const presentation = state.presentation;
  if (!pokemonSprite || !presentation.pokemonVisible) return;
  const { pokemonScale: scale } = layout;
  const size = 56 * scale;
  const layer = ensurePokemonLayer(renderer, size);
  const layerContext = layer.getContext('2d');
  layerContext.clearRect(0, 0, size, size);
  layerContext.imageSmoothingEnabled = false;
  layerContext.filter = [
    `brightness(${presentation.pokemonBrightness})`,
    `contrast(${presentation.pokemonContrast})`,
    `saturate(${presentation.pokemonSaturate})`,
    `invert(${presentation.pokemonInvert})`,
  ].join(' ');
  layerContext.drawImage(pokemonSprite, 0, 0, size, size);
  layerContext.filter = 'none';

  const centerX = Math.round(layout.user.x + presentation.pokemonX * scale);
  const centerY = Math.round(layout.user.y + presentation.pokemonY * scale);
  const left = centerX - size / 2;
  const top = centerY - size / 2;
  context.imageSmoothingEnabled = false;
  if (!presentation.waterStrength) {
    context.drawImage(layer, left, top);
    return;
  }
  for (let row = 0; row < size; row += scale) {
    const sourceHeight = Math.min(scale, size - row);
    const wave = Math.round(Math.sin((row / scale + presentation.waterPhase) * Math.PI / 16)
      * presentation.waterStrength * scale);
    context.drawImage(layer, 0, row, size, sourceHeight, left + wave, top + row, size, sourceHeight);
  }
}

// 원작 솔라빔은 (16,-8)px 간격의 고정 마디 네 개다. 어느 방향·거리로도 이어지도록
// 마디를 조준 방향으로 돌리고, 마디 사이를 같은 그림으로 채운다.
const BEAM_START_X = 64;
const BEAM_STEP = Object.freeze({ x: 16, y: -8 });
const BEAM_SECTIONS = 4;
const BEAM_CLEARANCE = 60; // 펫 몸통 밖에서 시작한다.

export function aimedBeamPieces({ x, name }, { user, target, effectScale }) {
  const dx = target.x - user.x;
  const dy = target.y - user.y;
  const distance = Math.hypot(dx, dy);
  const length = Math.max(0, distance - BEAM_CLEARANCE);
  const angle = Math.atan2(dy, dx) - Math.atan2(BEAM_STEP.y, BEAM_STEP.x);
  const at = (progress) => {
    const along = distance ? (distance - length + length * progress) / distance : 0;
    return { x: user.x + dx * along, y: user.y + dy * along, angle };
  };
  if (name === 'BATTLE_ANIM_OBJ_BEAM_TIP') return [at(1)];
  const section = Math.round((x - BEAM_START_X) / BEAM_STEP.x);
  const count = Math.max(1, Math.ceil(
    length / BEAM_SECTIONS / (Math.hypot(BEAM_STEP.x, BEAM_STEP.y) * effectScale),
  ));
  return Array.from({ length: count }, (_, index) => at((section + index / count) / BEAM_SECTIONS));
}

function drawObject(context, state, object, sheets, layout) {
  if (layout.flight && object.name.startsWith('BATTLE_ANIM_OBJ_BEAM')) {
    for (const piece of aimedBeamPieces(object, layout)) {
      context.save();
      context.translate(piece.x, piece.y);
      context.rotate(piece.angle);
      drawTiles(context, state, object, sheets, { x: 0, y: 0 }, layout.effectScale, 1);
      context.restore();
    }
    return;
  }
  const anchor = nativeToScreen(
    object.x + signed8(object.xOffset),
    object.y + signed8(object.yOffset),
    layout,
  );
  drawTiles(context, state, object, sheets, anchor, layout.effectScale, layout.mirror ? -1 : 1);
}

function drawTiles(context, state, object, sheets, anchor, scale, facing) {
  const step = object.renderStep;
  if (!step?.oam) return;
  const tiles = POKEGOLD_OAM_SETS[step.oam];
  if (!tiles) throw new Error(`Missing pokegold OAM set: ${step.oam}`);
  const source = tintedSheet(
    sheets,
    object.gfx,
    object.palette,
    state.presentation.objectPaletteMode,
    state.presentation.objectPalettePhase,
  );
  const columns = Math.max(1, Math.floor(source.width / 8));
  for (const tile of tiles) {
    const tileX = step.flipX ? -tile.x - 8 : tile.x;
    const tileY = step.flipY ? -tile.y - 8 : tile.y;
    const sourceX = (tile.tile % columns) * 8;
    const sourceY = Math.floor(tile.tile / columns) * 8;
    const flipX = Boolean(tile.flipX) !== Boolean(step.flipX);
    const flipY = Boolean(tile.flipY) !== Boolean(step.flipY);
    context.save();
    context.imageSmoothingEnabled = false;
    context.translate(
      Math.round(anchor.x + facing * (tileX + 4) * scale),
      Math.round(anchor.y + (tileY + 4) * scale),
    );
    context.scale(flipX ? -facing : facing, flipY ? -1 : 1);
    context.drawImage(source, sourceX, sourceY, 8, 8, -4 * scale, -4 * scale, 8 * scale, 8 * scale);
    context.restore();
  }
}

export class PokegoldAnimationRenderer {
  constructor() {
    this.sheets = null;
    this.pokemonLayer = null;
  }

  async load() {
    this.sheets = await loadPokegoldAssets();
    return this;
  }

  render(context, state, {
    pokemonSprite = null,
    width = context.canvas.width,
    height = context.canvas.height,
    layout: suppliedLayout = null,
  } = {}) {
    if (!this.sheets) return false;
    const layout = suppliedLayout || pokegoldLayout(width, height);
    const behind = state.objects.filter(({ priority }) => priority);
    const front = state.objects.filter(({ priority }) => !priority);
    behind.forEach((object) => drawObject(context, state, object, this.sheets, layout));
    drawPokemon(this, context, state, pokemonSprite, layout);
    front.forEach((object) => drawObject(context, state, object, this.sheets, layout));
    return true;
  }
}
