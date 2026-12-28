// AI-GENERATED: pret/pokegold의 Gold 야생 출현표(풀숲·물가·낚시·박치기 나무·대량발생·벌레잡기 대회)를 종별 카탈로그로 모은다.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GEN2_SPECIES } from '../src/core/data/gen2-data.generated.js';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sourceRoot = resolve(process.argv[2] || '/tmp/pokegold');
const outputPath = join(repoRoot, 'src/core/data/gold-wild.generated.js');
const PERIODS = ['morn', 'day', 'nite'];
const GRASS_RATES = [30, 30, 20, 10, 5, 4, 1];
const WATER_RATES = [60, 30, 10];

const speciesIds = new Map(Object.values(GEN2_SPECIES).map((species) => [species.constant, species.id]));
const catalog = new Map();

function goldLines(name) {
  let enabled = true;
  return readFileSync(join(sourceRoot, `data/wild/${name}.asm`), 'utf8').split(/\r?\n/).map((line) => line.trim())
    .filter((line) => {
      if (/^(IF|ELIF) DEF\(_GOLD\)$/.test(line) || line === 'ENDC') { enabled = true; return false; }
      if (/^(IF|ELIF) DEF\(_SILVER\)$/.test(line)) { enabled = false; return false; }
      return enabled && line;
    });
}

// rarity는 그 종이 가장 잘 나오는 곳의 슬롯 확률(%)이다.
function add(constant, level, periods, rarity) {
  const id = speciesIds.get(constant);
  if (!id) throw new Error(`도감 번호를 찾을 수 없습니다: ${constant}`);
  const row = catalog.get(id) || { id, minLevel: level, maxLevel: level, periods: new Set(), rarity: 0 };
  row.minLevel = Math.min(row.minLevel, level);
  row.maxLevel = Math.max(row.maxLevel, level);
  row.rarity = Math.max(row.rarity, rarity);
  for (const period of periods) row.periods.add(period);
  catalog.set(id, row);
}

for (const name of ['johto_grass', 'kanto_grass', 'swarm_grass']) {
  let period = null;
  let slot = 0;
  let skipped = false;
  for (const line of goldLines(name)) {
    const map = line.match(/^def_grass_wildmons (\w+)/)?.[1];
    // 안농은 쓸 수 있는 기술(잠재파워)이 전투 엔진에 없어 제외한다.
    if (map) skipped = map.startsWith('RUINS_OF_ALPH_INNER');
    const label = line.match(/^;\s*(morn|day|nite)$/)?.[1];
    if (label) { period = label; slot = 0; continue; }
    const entry = line.match(/^db\s+(\d+),\s*([A-Z_0-9]+)$/);
    if (!entry || skipped) continue;
    add(entry[2], Number(entry[1]), [period], GRASS_RATES[slot]);
    slot += 1;
  }
}

for (const name of ['johto_water', 'kanto_water', 'swarm_water']) {
  let slot = 0;
  for (const line of goldLines(name)) {
    if (line.startsWith('def_water_wildmons')) slot = 0;
    const entry = line.match(/^db\s+(\d+),\s*([A-Z_0-9]+)$/);
    if (!entry) continue;
    add(entry[2], Number(entry[1]), PERIODS, WATER_RATES[slot]);
    slot += 1;
  }
}

let previousChance = 0;
for (const line of goldLines('fish')) {
  if (line.startsWith('.')) previousChance = 0;
  const entry = line.match(/^db\s+(\d+) percent(?: \+ 1)?,\s*([A-Z_0-9]+),\s*(\d+)/);
  const chance = Number(line.match(/^db\s+(\d+) percent/)?.[1] || 0);
  if (entry) add(entry[2], Number(entry[3]), PERIODS, chance - previousChance);
  if (chance) previousChance = chance;
  const timed = line.match(/^db\s+([A-Z_0-9]+),\s*(\d+),\s*([A-Z_0-9]+),\s*(\d+)/);
  if (timed) {
    add(timed[1], Number(timed[2]), ['morn', 'day'], 10);
    add(timed[3], Number(timed[4]), ['nite'], 10);
  }
}

for (const line of goldLines('treemons')) {
  const entry = line.match(/^db\s+(\d+),\s*([A-Z_0-9]+),\s*(\d+)$/);
  if (entry) add(entry[2], Number(entry[3]), PERIODS, Number(entry[1]));
}
for (const line of goldLines('bug_contest_mons')) {
  const entry = line.match(/^db\s+(\d+),\s*([A-Z_0-9]+),\s*(\d+),\s*(\d+)$/);
  if (!entry) continue;
  add(entry[2], Number(entry[3]), ['morn', 'day'], Number(entry[1]));
  add(entry[2], Number(entry[4]), ['morn', 'day'], Number(entry[1]));
}

const rows = [...catalog.values()].sort((a, b) => a.id - b.id)
  .map((row) => ({ ...row, periods: PERIODS.filter((period) => row.periods.has(period)) }));
writeFileSync(outputPath, [
  '// AI-GENERATED: scripts/generate-pokegold-wild.mjs로 생성. 직접 수정하지 않는다.',
  '// Source: pret/pokegold data/wild (Gold)',
  'export const GOLD_WILD_CATALOG = Object.freeze([',
  ...rows.map((row) => `  ${JSON.stringify(row)},`),
  ']);',
  '',
].join('\n'));
console.log(`Generated ${rows.length} species in ${outputPath}`);
