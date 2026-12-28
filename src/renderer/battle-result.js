// AI-GENERATED: 전투 종료 payload를 결과판 표시 데이터로 변환한다.
import { withParticle } from './battle-view.js';

export function battleResultView(payload) {
  const winner = payload?.battle?.winner;
  if (!winner) return null;
  if (winner === 'caught') {
    const { caughtName, joinedParty } = payload.resultChanges;
    return {
      won: true,
      title: '포획',
      xpText: `신난다! ${withParticle(caughtName, ['을', '를'])} 잡았다!`,
      detail: joinedParty ? '파티에 들어왔습니다' : '파티가 가득 차 박스로 보냈습니다',
    };
  }
  const reward = winner === 'player' ? Math.max(0, Math.floor(Number(payload.reward) || 0)) : 0;
  const level = Math.max(1, Math.floor(Number(payload.level) || 1));
  const totalXp = Math.max(0, Math.floor(Number(payload.totalXp) || 0));
  const leveledUp = Boolean(payload.resultChanges?.leveledUp);
  const { badgeEarned, becameChampion } = payload.resultChanges || {};
  let detail = '획득 XP 0 · 포켓몬은 회복했습니다';
  if (winner === 'player') {
    detail = `${leveledUp ? '레벨 업 · ' : ''}Lv.${level} · 총 ${totalXp} XP`;
    if (badgeEarned) detail = `${badgeEarned}를 손에 넣었다! · Lv.${level}`;
    if (becameChampion) detail = `성도지방의 새로운 챔피언이 되었다! · Lv.${level}`;
  }
  return {
    won: winner === 'player',
    title: winner === 'player' ? '승리' : '패배',
    xpText: `+${reward} XP`,
    detail,
  };
}
