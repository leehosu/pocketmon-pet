// AI-GENERATED: 상세 패널에서 쓴 기술을 펫 위치에서 마우스 위치로 조준한다.
export const SKILL_AIM_MS = 1000;

// 자기 자신에게 쓰는 기술은 조준하지 않고 펫 자리에서 바로 재생한다.
const SELF_SKILL_EFFECTS = new Set(['gsc_synthesis', 'gsc_light_screen']);

export function isSelfSkill(effect) {
  return SELF_SKILL_EFFECTS.has(effect);
}

// 화면 좌표를 오버레이 창 안의 좌표로 바꾼다. 마우스가 다른 모니터에 있으면 펫 쪽 화면 가장자리에 맞춘다.
export function skillAim(pet, cursor, overlay) {
  const clamp = (value, max) => Math.max(0, Math.min(max, value));
  return {
    user: { x: pet.x - overlay.x, y: pet.y - overlay.y },
    target: {
      x: clamp(cursor.x - overlay.x, overlay.width),
      y: clamp(cursor.y - overlay.y, overlay.height),
    },
  };
}
