// AI-GENERATED: 교체·도구 사용 가능 여부. 메인은 요청을 거를 때, 렌더러는 이유를 보여줄 때 같은 규칙을 쓴다.
import { ITEMS } from './collection.js';
import { isCommitted, isTrapped } from './gen2-battle.js';

function switchError(battle, index) {
  const target = battle.party[index];
  if (!target) return '그 포켓몬은 없다!';
  if (target.hp <= 0) return '싸울 기운이 남아 있지 않다!';
  if (index === battle.active) return '이미 싸우고 있다!';
  return !battle.mustSwitch && isTrapped(battle.player) ? '붙잡혀 있어 바꿀 수 없다!' : null;
}

function potionError(battle, index) {
  const target = battle.party[index];
  return target && target.hp > 0 && target.hp < target.maxHp ? null : '써도 효과가 없다!';
}

function ballError({ battleKind, storageFull }) {
  if (battleKind === 'trainer') return '남의 포켓몬을 훔치면 도둑!';
  return storageFull ? '박스가 가득 차서 잡을 수 없다!' : null;
}

// 쓸 수 있으면 null, 없으면 화면에 보여줄 이유.
export function battleActionError(battle, action, { battleKind, bag, storageFull }) {
  if (battle.mustSwitch && action.type !== 'switch') return '다음 포켓몬을 골라야 한다!';
  if (!battle.mustSwitch && action.type !== 'move' && isCommitted(battle.player)) return '아직 기술이 끝나지 않았다!';
  switch (action.type) {
    case 'move':
      return battle.player.moves.some(({ slug }) => slug === action.move) ? null : '쓸 수 없는 기술이다!';
    case 'switch':
      return switchError(battle, action.index);
    case 'potion':
      return bag.potion > 0 ? potionError(battle, action.index) : `${ITEMS.potion.name}이 없다!`;
    case 'ball':
      return bag['poke-ball'] > 0 ? ballError({ battleKind, storageFull }) : `${ITEMS['poke-ball'].name}이 없다!`;
    default:
      return '할 수 없는 행동이다!';
  }
}
