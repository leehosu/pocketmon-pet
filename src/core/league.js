// AI-GENERATED: 도라지 체육관부터 챔피언까지의 도전 순서·해금 조건·진행 상태를 관리한다.
import { GOLD_LEAGUE } from './data/gold-league.generated.js';
import { ROCKET_GRUNTS } from './azalea-story.js';

export const TRAINER_MIN_DELAY_MS = 2 * 60 * 1000;
export const TRAINER_MAX_DELAY_MS = 5 * 60 * 1000;
export const TRAINER_APPEARANCE_MS = 60 * 1000;
export const TRAINER_RETRY_MS = 30 * 60 * 1000;
export const TRAINER_LOSS_RETRY_MS = 15 * 60 * 1000;

const gym = (id, name, city, badgeKey, badgeName, requiredLevel, line, winLine) => ({
  id, name, kind: 'gym', role: `${city} 체육관 관장`, trainerClass: `체육관 관장 ${name}`, badgeKey, badgeName, requiredLevel, line, winLine,
});
const elite = (id, name, requiredLevel, line, winLine) => ({
  id, name, kind: 'elite', role: '석영고원 · 사천왕', trainerClass: `사천왕 ${name}`, requiredLevel, line, winLine,
});

// 원작에서 순서가 자유로운 인주시티 이후 세 곳은 레벨이 낮은 관장부터 잇는다.
const LEAGUE = [
  { ...gym('falkner', '비상', '도라지시티', 'zephyr', '윙배지', 10, '새처럼 우아한 비행포켓몬의 힘, 받아낼 수 있겠어?', '아버지의 새들이… 좋아, 이 배지는 네 거야.'), requiredWins: 3 },
  ...ROCKET_GRUNTS.map((grunt) => ({
    ...grunt, kind: 'rocket', trainerClass: '로켓단 조무래기', requiredLevel: 14,
    dvs: { attack: 9, defense: 10, speed: 7, special: 7 },
  })),
  gym('bugsy', '호일', '고동마을', 'hive', '인섹트배지', 15, '벌레포켓몬에 관한 지식이라면 누구에게도 지지 않아!', '굉장해! 아직 연구할 게 많다는 걸 알았어.'),
  gym('whitney', '꼭두', '금빛시티', 'plain', '레귤러배지', 21, '귀여운 포켓몬이 좋아서 시작했는데, 나 꽤 강하다?', '으앙… 너무해! 훌쩍, 배지 가져가.'),
  gym('morty', '유빈', '인주시티', 'fog', '팬텀배지', 26, '보이지 않는 것을 보는 수행을 해 왔다. 네 미래도 보여.', '네가 나보다 앞을 보고 있었군.'),
  gym('chuck', '사도', '진청시티', 'storm', '쇼크배지', 29, '폭포를 맞으며 단련한 이 몸과 포켓몬을 넘어 봐라!', '와하하! 한 방 먹었다. 더 단련해야겠어!'),
  gym('pryce', '류옹', '황토마을', 'glacier', '아이스배지', 31, '긴 세월을 견딘 얼음의 무게를 보여 주마.', '얼어 있던 마음까지 녹이는 싸움이었다.'),
  gym('jasmine', '규리', '담청시티', 'mineral', '스틸배지', 34, '강철타입… 단단하고 차갑고 날카로운 포켓몬이에요.', '당신은 저보다 강하고, 다정하네요.'),
  gym('clair', '이향', '검은먹시티', 'rising', '라이징배지', 40, '최강의 드래곤 조련사인 나에게 도전하겠다고?', '인정할 수 없지만… 진 건 진 거야. 받아.'),
  elite('will', '일목', 43, '세계를 돌며 에스퍼 기술을 갈고닦았지. 시작해 볼까?', '졌지만 후회는 없어. 앞으로 나아가게.'),
  elite('koga', '독수', 44, '독의 무서움을 온몸으로 알게 해 주마. 후후후…', '훌륭하군. 다음 방에서도 방심하지 마라.'),
  elite('bruno', '시바', 45, '포켓몬과 함께 한계까지 단련했다. 우! 하!', '내 힘이 다했다. 가라, 다음 상대에게!'),
  elite('karen', '카렌', 47, '강한 포켓몬, 약한 포켓몬. 그건 사람이 멋대로 정한 거야.', '정말 마음에 드는 싸움이야. 챔피언이 기다려.'),
  {
    id: 'champion', name: '목호', kind: 'champion', role: '석영고원 · 챔피언', trainerClass: '챔피언 목호', requiredLevel: 50,
    line: '기다리고 있었다. 성도 최강의 드래곤들이 상대하마!', winLine: '새로운 챔피언의 탄생이다. 네 포켓몬들을 자랑스러워해라!',
  },
];

export const CHALLENGES = Object.freeze(LEAGUE.map((entry) => Object.freeze({
  action: `${entry.name}에게 도전한다`,
  ...entry,
  ...GOLD_LEAGUE[entry.id],
  smart: entry.kind !== 'rocket',
})));
export const GYMS = CHALLENGES.filter(({ kind }) => kind === 'gym');
const ELITES = CHALLENGES.filter(({ kind }) => ['elite', 'champion'].includes(kind));
const FINAL_BADGE_FOR_ROCKETS = 'hive';

const count = (value, limit) => Math.max(0, Math.min(limit, Math.floor(Number(value) || 0)));

export function normalizeGymBadges(value) {
  const owned = new Set(Array.isArray(value) ? value : []);
  return GYMS.map(({ badgeKey }) => badgeKey).filter((badge) => owned.has(badge));
}

export function normalizeStoryProgress(value) {
  return {
    slowpokeWellGrunts: count(value?.slowpokeWellGrunts, ROCKET_GRUNTS.length),
    leagueWins: count(value?.leagueWins, ELITES.length),
  };
}

function isCleared(state, challenge) {
  if (challenge.kind === 'gym') return state.gymBadges.includes(challenge.badgeKey);
  if (challenge.kind === 'rocket') {
    return state.gymBadges.includes(FINAL_BADGE_FOR_ROCKETS)
      || state.storyProgress.slowpokeWellGrunts > ROCKET_GRUNTS.findIndex(({ id }) => id === challenge.id);
  }
  return state.storyProgress.leagueWins > ELITES.indexOf(challenge);
}

export function currentChallenge(state) {
  return CHALLENGES.find((challenge) => !isCleared(state, challenge)) || null;
}

// 아직 못 채운 조건. 비어 있으면 도전할 수 있다.
export function missingRequirements(state, challenge) {
  const missing = [];
  if (!state.hatched) missing.push('부화');
  if (state.level < challenge.requiredLevel) missing.push(`Lv.${challenge.requiredLevel}`);
  const wins = state.battleProfile?.wins || 0;
  if (wins < (challenge.requiredWins || 0)) missing.push(`배틀 ${challenge.requiredWins}승 (현재 ${wins}승)`);
  return missing;
}

export function readyChallenge(state) {
  const challenge = currentChallenge(state);
  return challenge && !missingRequirements(state, challenge).length ? challenge : null;
}

export function recordChallengeVictory(state, trainerId) {
  const challenge = currentChallenge(state);
  if (challenge?.id !== trainerId) return state;
  if (challenge.kind === 'gym') {
    return { ...state, gymBadges: normalizeGymBadges([...state.gymBadges, challenge.badgeKey]) };
  }
  const counter = challenge.kind === 'rocket' ? 'slowpokeWellGrunts' : 'leagueWins';
  return { ...state, storyProgress: { ...state.storyProgress, [counter]: state.storyProgress[counter] + 1 } };
}

export function isChampion(state) {
  return state.storyProgress.leagueWins >= ELITES.length;
}

export function storySteps(state) {
  const current = currentChallenge(state);
  return CHALLENGES.map((challenge) => {
    const status = isCleared(state, challenge) ? 'cleared' : challenge === current ? 'current' : 'locked';
    return { challenge, status, missing: status === 'current' ? missingRequirements(state, challenge) : [] };
  });
}

export function trainerAppearanceDelayMs(rng = Math.random) {
  const value = Math.max(0, Math.min(0.999999999, Number(rng()) || 0));
  return TRAINER_MIN_DELAY_MS + Math.floor(value * (TRAINER_MAX_DELAY_MS - TRAINER_MIN_DELAY_MS + 1));
}

export function trainerBattleExperience(team, experienceForSpecies) {
  return team.reduce((total, member) => (
    total + Math.floor(experienceForSpecies(member.speciesId, member.level) * 1.5)
  ), 0);
}
