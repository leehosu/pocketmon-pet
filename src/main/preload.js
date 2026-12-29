import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('pkmn', {
  onState: (cb) => ipcRenderer.on('state', (_e, payload) => cb(payload)),
  moveWindowBy: (dx, dy) => ipcRenderer.send('pkmn:move-window', { dx, dy }),
  setDetail: (open) => ipcRenderer.send('pkmn:set-detail', !!open),
  playSkill: (effect) => ipcRenderer.send('pkmn:play-skill', String(effect)),
  onSkillAim: (cb) => ipcRenderer.on('skill-aim', (_e, payload) => cb(payload)),
  onSkillFire: (cb) => ipcRenderer.on('skill-fire', (_e, payload) => cb(payload)),
  hatch: () => ipcRenderer.send('pkmn:hatch'),
  evolve: () => ipcRenderer.send('pkmn:evolve'),
  onWildState: (cb) => ipcRenderer.on('wild-state', (_e, payload) => cb(payload)),
  acceptEncounter: (id) => ipcRenderer.send('pkmn:accept-encounter', String(id)),
  onGymLeaderState: (cb) => ipcRenderer.on('gym-leader-state', (_e, payload) => cb(payload)),
  acceptGymLeader: (id) => ipcRenderer.send('pkmn:accept-gym-leader', String(id)),
  dismissGymLeader: (id) => ipcRenderer.send('pkmn:dismiss-gym-leader', String(id)),
  onBattleState: (cb) => ipcRenderer.on('battle-state', (_e, payload) => cb(payload)),
  sendBattleAction: (payload) => ipcRenderer.send('pkmn:battle-action', payload),
  leaveBattle: (id) => ipcRenderer.send('pkmn:leave-battle', String(id)),
  onCollectionState: (cb) => ipcRenderer.on('collection-state', (_e, payload) => cb(payload)),
  openCollection: () => ipcRenderer.send('pkmn:open-collection'),
  sendCollectionAction: (action) => ipcRenderer.send('pkmn:collection-action', action),
});
