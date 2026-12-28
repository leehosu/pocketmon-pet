// AI-GENERATED: pret/pokegold의 포획률·성별 비율·성장곡선·레벨 진화·레벨 기술과 PokéAPI 한글 이름을 정적 표로 변환한다.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GEN2_MOVES, GEN2_SPECIES } from '../src/core/data/gen2-data.generated.js';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sourceRoot = resolve(process.argv[2] || '/tmp/pokegold');
const outputPath = join(repoRoot, 'src/core/data/gold-growth.generated.js');
const CSV_BASE = 'https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv';
const KOREAN_LANGUAGE_ID = '3';

const moveIds = new Map(Object.values(GEN2_MOVES).map((move) => [move.constant, move.id]));
const speciesIds = new Map(Object.values(GEN2_SPECIES).map((species) => [species.constant, species.id]));

async function csvRows(name) {
  const response = await fetch(`${CSV_BASE}/${name}.csv`);
  if (!response.ok) throw new Error(`${name}.csv ${response.status}`);
  return (await response.text()).trim().split(/\r?\n/).slice(1).map((line) => line.split(','));
}

function goldLines(source) {
  let enabled = true;
  return source.split(/\r?\n/).map((raw) => raw.replace(/;.*/, '').trim()).filter((line) => {
    if (line === 'IF DEF(_GOLD)') { enabled = true; return false; }
    if (line === 'ELIF DEF(_SILVER)' || line === 'IF DEF(_SILVER)') { enabled = false; return false; }
    if (line === 'ELIF DEF(_GOLD)') { enabled = true; return false; }
    if (line === 'ENDC') { enabled = true; return false; }
    return enabled && line;
  });
}

function required(map, key, label) {
  const value = map.get(key);
  if (!value) throw new Error(`${label}을(를) 찾을 수 없습니다: ${key}`);
  return value;
}

function parseBaseStats() {
  const dir = join(sourceRoot, 'data/pokemon/base_stats');
  const result = new Map();
  for (const file of readdirSync(dir).filter((name) => name.endsWith('.asm'))) {
    const source = readFileSync(join(dir, file), 'utf8');
    const id = Number(source.match(/^\s*db\s+[A-Z0-9_]+\s*;\s*(\d+)/m)?.[1]);
    const catchRate = Number(source.match(/^\s*db\s+(\d+)\s*;\s*catch rate/m)?.[1]);
    const gender = source.match(/^\s*db\s+GENDER_(\w+)/m)?.[1];
    const growth = source.match(/^\s*db\s+GROWTH_([A-Z_]+)/m)?.[1];
    if (!id || !catchRate || !growth || !gender) throw new Error(`지원하지 않는 base stat 파일: ${file}`);
    result.set(id, { catchRate, gender, growth });
  }
  return result;
}

function parseEvosAttacks() {
  const pointers = [...readFileSync(join(sourceRoot, 'data/pokemon/evos_attacks_pointers.asm'), 'utf8')
    .matchAll(/^\s*dw\s+(\w+EvosAttacks)/gm)].map((match) => match[1]);
  const blocks = new Map();
  let current = null;
  for (const line of goldLines(readFileSync(join(sourceRoot, 'data/pokemon/evos_attacks.asm'), 'utf8'))) {
    const label = line.match(/^(\w+EvosAttacks)::?$/)?.[1];
    if (label) { current = []; blocks.set(label, current); } else if (current) current.push(line);
  }
  return new Map(pointers.map((label, index) => {
    const evolutions = [];
    const moves = [];
    for (const line of required(blocks, label, '진화·기술표')) {
      const evolution = line.match(/^db\s+EVOLVE_LEVEL,\s*(\d+),\s*(\w+)$/);
      if (evolution) {
        evolutions.push({ level: Number(evolution[1]), to: required(speciesIds, evolution[2], '종') });
        continue;
      }
      const move = line.match(/^db\s+(\d+),\s*(\w+)$/);
      if (move) moves.push([Number(move[1]), required(moveIds, move[2], '기술')]);
    }
    return [index + 1, { evolution: evolutions[0] || null, moves }];
  }));
}

const [speciesNameRows, moveNameRows, moveRows] = await Promise.all(
  ['pokemon_species_names', 'move_names', 'moves'].map(csvRows),
);
const koreanNames = (rows) => new Map(rows
  .filter((row) => row[1] === KOREAN_LANGUAGE_ID).map((row) => [Number(row[0]), row[2]]));
const speciesNames = koreanNames(speciesNameRows);
const moveNames = koreanNames(moveNameRows);
const moveSlugs = new Map(moveRows.map((row) => [Number(row[0]), row[1]]));

const baseStats = parseBaseStats();
const evosAttacks = parseEvosAttacks();
const speciesLines = Object.values(GEN2_SPECIES).map(({ id }) => {
  const row = {
    name: required(speciesNames, id, '한글 종 이름'),
    ...required(baseStats, id, 'base stat'),
    ...required(evosAttacks, id, '진화·기술표'),
  };
  return `  ${id}: ${JSON.stringify(row)},`;
});
const moveLines = Object.values(GEN2_MOVES).map(({ id }) => (
  `  ${id}: ${JSON.stringify({ slug: required(moveSlugs, id, '기술 slug'), name: required(moveNames, id, '한글 기술 이름') })},`
));

writeFileSync(outputPath, [
  '// AI-GENERATED: scripts/generate-pokegold-growth.mjs로 생성. 직접 수정하지 않는다.',
  '// Source: pret/pokegold (Gold), 한글 이름은 PokéAPI CSV.',
  'export const GOLD_GROWTH = Object.freeze({',
  ...speciesLines,
  '});',
  'export const GOLD_MOVE_NAMES = Object.freeze({',
  ...moveLines,
  '});',
  '',
].join('\n'));
console.log(`Generated ${outputPath}`);
