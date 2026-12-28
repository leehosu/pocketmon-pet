// AI-GENERATED: pret/pokegold의 관장·사천왕·챔피언 파티, DV, 전투 스프라이트를 정적 표로 변환한다.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GEN2_MOVES, GEN2_SPECIES } from '../src/core/data/gen2-data.generated.js';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sourceRoot = resolve(process.argv[2] || '/tmp/pokegold');
const outputPath = join(repoRoot, 'src/core/data/gold-league.generated.js');
const TRAINERS = [
  'falkner', 'bugsy', 'whitney', 'morty', 'chuck', 'pryce', 'jasmine', 'clair',
  'will', 'koga', 'bruno', 'karen', 'champion',
];

const moveIds = new Map(Object.values(GEN2_MOVES).map((move) => [move.constant, move.id]));
const speciesIds = new Map(Object.values(GEN2_SPECIES).map((species) => [species.constant, species.id]));
const parties = readFileSync(join(sourceRoot, 'data/trainers/parties.asm'), 'utf8');
const dvLines = readFileSync(join(sourceRoot, 'data/trainers/dvs.asm'), 'utf8');

function required(value, label) {
  if (value == null) throw new Error(`찾을 수 없습니다: ${label}`);
  return value;
}

function parseTrainer(id) {
  const label = `${id[0].toUpperCase()}${id.slice(1)}Group:`;
  const start = parties.indexOf(label);
  if (start < 0) throw new Error(`파티를 찾을 수 없습니다: ${id}`);
  const block = parties.slice(start, parties.indexOf('db -1', start));
  const team = [...block.matchAll(/^\s*db\s+(\d+),\s*(\w+),\s*(.+)$/gm)].map(([, level, species, moves]) => ({
    speciesId: required(speciesIds.get(species), species),
    level: Number(level),
    moveIds: moves.split(',').map((move) => move.trim()).filter((move) => move !== 'NO_MOVE')
      .map((move) => required(moveIds.get(move), move)),
  }));
  const dvs = required(
    dvLines.match(new RegExp(`dn\\s+(\\d+),\\s*(\\d+),\\s*(\\d+),\\s*(\\d+)\\s*; ${id.toUpperCase()}\\b`)),
    `${id} DV`,
  ).slice(1).map(Number);
  const sprite = readFileSync(join(sourceRoot, `gfx/trainers/${id}.png`)).toString('base64');
  return {
    dvs: { attack: dvs[0], defense: dvs[1], speed: dvs[2], special: dvs[3] },
    team,
    sprite: `data:image/png;base64,${sprite}`,
  };
}

writeFileSync(outputPath, [
  '// AI-GENERATED: scripts/generate-pokegold-league.mjs로 생성. 직접 수정하지 않는다.',
  '// Source: pret/pokegold data/trainers, gfx/trainers',
  'export const GOLD_LEAGUE = Object.freeze({',
  ...TRAINERS.map((id) => `  ${id}: ${JSON.stringify(parseTrainer(id))},`),
  '});',
  '',
].join('\n'));
console.log(`Generated ${outputPath}`);
