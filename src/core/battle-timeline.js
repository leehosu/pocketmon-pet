// AI-GENERATED: 메인 프로세스의 기술 이펙트와 렌더러의 대사·피격 타이밍을 같은 축에 맞춘다.
export const BATTLE_ACTION_MS = 1700;
export const BATTLE_IMPACT_MS = 700;
export const BATTLE_DETAIL_MS = 350;
export const TRAINER_WIN_LINE_MS = 2200; // 진 트레이너의 대사를 읽는 시간

const ACTION_KINDS = new Set(['move', 'unable', 'switch', 'item', 'ball']);
// 볼이 한 번 흔들리는 시간. battle-window.html의 ball-shake 애니메이션 길이와 맞춘다.
const DETAIL_MS_BY_KIND = { shake: 800 };

export function battleEventSchedule(events = []) {
  let nextAction = 0;
  let nextDetail = 0;

  return events.map((event) => {
    if (ACTION_KINDS.has(event?.kind)) {
      const at = Math.max(nextAction, nextDetail);
      nextAction = at + BATTLE_ACTION_MS;
      nextDetail = at + BATTLE_IMPACT_MS;
      return { event, at };
    }
    const at = nextDetail;
    nextDetail += DETAIL_MS_BY_KIND[event?.kind] || BATTLE_DETAIL_MS;
    return { event, at };
  });
}

export function battleTimelineDuration(events = []) {
  const schedule = battleEventSchedule(events);
  if (!schedule.length) return 0;
  return Math.max(...schedule.map(({ at }) => at)) + BATTLE_DETAIL_MS;
}
