// AI-GENERATED: pokegold PokeBallEffect·GetPokeBallWobble의 몬스터볼 판정을 재현한다.

// data/battle/wobble_probabilities.asm: [포획값 상한, 흔들릴 확률(/256)]
const WOBBLE_PROBABILITIES = [
  [1, 63], [2, 75], [3, 84], [4, 90], [5, 95], [7, 103], [10, 113], [15, 126],
  [20, 134], [30, 149], [40, 160], [50, 169], [60, 177], [80, 191], [100, 201], [120, 211],
  [140, 220], [160, 227], [180, 234], [200, 240], [220, 246], [240, 251], [254, 253], [255, 255],
];
export const MAX_SHAKES = 3;

// 화상·독·마비에 보너스가 없는 것은 원작 버그까지 그대로 따른 결과다.
export function finalCatchRate({ hp, maxHp, catchRate, status }) {
  const tripleMax = maxHp * 3;
  const base = Math.max(1, Math.floor(((tripleMax - Math.max(1, hp * 2)) * catchRate) / tripleMax));
  return Math.min(255, base + (status === 'freeze' ? 10 : 0));
}

// nextByte: 0~255 난수를 돌려주는 함수
export function throwPokeBall(target, nextByte) {
  const rate = finalCatchRate(target);
  if (nextByte() <= rate) return { caught: true, shakes: MAX_SHAKES };
  const [, probability] = WOBBLE_PROBABILITIES.find(([limit]) => limit >= rate);
  let shakes = 0;
  while (shakes < MAX_SHAKES && nextByte() < probability) shakes += 1;
  return { caught: false, shakes };
}
