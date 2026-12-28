// AI-GENERATED: 파티·박스, 도감, 가방 창. 메인이 보낸 상태를 그리고 정리 요청만 돌려보낸다.
import { XP_RULES } from '../core/xp-engine.js';
import { typeLabel } from './battle-view.js';
import { loadSpriteCutout } from './sprite-alpha.js';

const RELEASE_CONFIRM_MS = 3000;
const ITEM_NOTES = {
  'poke-ball': '야생 포켓몬을 잡는다. 체력을 줄일수록 잘 잡힌다.',
  potion: '배틀 중 포켓몬 한 마리의 HP를 20 회복한다.',
};

const $ = (id) => document.getElementById(id);
const tabs = [...document.querySelectorAll('[data-tab]')];
let confirmingRelease = null;
let latest = null;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function sprite(src) {
  const canvas = element('canvas');
  canvas.width = 56;
  canvas.height = 56;
  if (src) {
    loadSpriteCutout(src).then((image) => {
      const x = Math.round((canvas.width - image.width) / 2);
      canvas.getContext('2d').drawImage(image, x, canvas.height - image.height);
    }).catch(() => {});
  }
  return canvas;
}

function send(type, id) {
  window.pkmn.sendCollectionAction({ type, id });
}

function actionButton(label, onClick, { className, disabled } = {}) {
  const button = element('button', className, label);
  button.type = 'button';
  button.disabled = Boolean(disabled);
  button.addEventListener('click', onClick);
  return button;
}

// 놓아주기는 되돌릴 수 없어 같은 자리에서 한 번 더 눌러야 실행한다.
function releaseButton(id) {
  if (confirmingRelease !== id) {
    return actionButton('놓아주기', () => {
      confirmingRelease = id;
      setTimeout(() => {
        if (confirmingRelease !== id) return;
        confirmingRelease = null;
        render(latest);
      }, RELEASE_CONFIRM_MS);
      render(latest);
    });
  }
  return actionButton('정말?', () => {
    confirmingRelease = null;
    send('release', id);
  }, { className: 'danger' });
}

function pokemonRow(pokemon, { inBox, partyFull }) {
  const row = element('div', 'mon');
  const body = element('div');
  body.append(element('div', 'name', `${pokemon.name} Lv.${pokemon.level}`));
  const bar = element('div', 'xp');
  const fill = element('span');
  fill.style.width = `${Math.round(pokemon.progress * 100)}%`;
  bar.append(fill);
  body.append(bar, element('div', 'info', `${pokemon.types.map(typeLabel).join('·')} | ${pokemon.moves.join(', ')}`));
  if (pokemon.evolution && !pokemon.evolution.ready) {
    body.append(element('div', 'info', `Lv.${pokemon.evolution.level}에 ${pokemon.evolution.name}`));
  }
  const actions = element('div', 'actions');
  if (pokemon.partner) {
    actions.append(element('span', 'info', '파트너'));
  } else {
    if (pokemon.evolution?.ready) {
      actions.append(actionButton('진화', () => send('evolve', pokemon.id), { className: 'evolve' }));
    }
    if (inBox) {
      actions.append(
        actionButton('파티로', () => send('to-party', pokemon.id), { disabled: partyFull }),
        releaseButton(pokemon.id),
      );
    } else {
      actions.append(actionButton('박스로', () => send('to-box', pokemon.id)));
    }
  }
  row.append(sprite(pokemon.sprite), body, actions);
  return row;
}

function dexCell({ speciesId, status, name, sprite: src }) {
  const cell = element('div', `dex ${status}`);
  cell.append(
    status === 'unknown' ? element('div', 'blank', '?') : sprite(src),
    element('span', 'no', `No.${String(speciesId).padStart(3, '0')}`),
    element('span', '', name || '???'),
  );
  return cell;
}

function itemRow({ item, name, xpPerItem, count }, dailyXp) {
  const row = element('div', 'item');
  const body = element('div');
  body.append(
    element('b', '', name),
    element('p', '', ITEM_NOTES[item]),
    element('p', '', `하루 코딩 XP ${xpPerItem}마다 1개. ${dailyXp < XP_RULES.dailyCap
      ? `다음까지 ${xpPerItem - (dailyXp % xpPerItem)} XP` : '오늘 몫은 모두 받았다'}`),
  );
  row.append(body, element('b', '', `×${count}`));
  return row;
}

function render(payload) {
  latest = payload;
  $('notice').hidden = !payload.notice;
  $('notice').textContent = payload.notice || '';
  const empty = (text) => [element('p', 'empty', text)];
  $('party').replaceChildren(...(payload.party.length
    ? payload.party.map((entry) => pokemonRow(entry, { inBox: false }))
    : empty('아직 알이다. 부화하면 여기에 나타난다.')));
  $('stored').textContent = `포획 ${payload.stored}/${payload.storageLimit}`;
  $('box').replaceChildren(...(payload.box.length
    ? payload.box.map((entry) => pokemonRow(entry, { inBox: true, partyFull: payload.partyFull }))
    : empty('비어 있다. 파티가 가득 차면 새로 잡은 포켓몬이 이리로 온다.')));
  const caught = payload.dex.filter(({ status }) => status === 'caught').length;
  const seen = payload.dex.filter(({ status }) => status !== 'unknown').length;
  $('dex-count').textContent = `잡음 ${caught} · 발견 ${seen} / 전체 ${payload.dex.length}`;
  $('dex-grid').replaceChildren(...payload.dex.map(dexCell));
  $('bag').replaceChildren(...payload.bag.map((entry) => itemRow(entry, payload.dailyXp)));
}

for (const tab of tabs) {
  tab.addEventListener('click', () => {
    $('notice').hidden = true;
    for (const other of tabs) {
      other.setAttribute('aria-selected', String(other === tab));
      $(other.dataset.tab).hidden = other !== tab;
    }
  });
}

window.pkmn.onCollectionState(render);
