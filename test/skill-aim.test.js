import { describe, expect, it } from 'vitest';
import { skillAim } from '../src/core/skill-aim.js';

describe('skill aim', () => {
  const overlay = { x: -1440, y: 25, width: 1440, height: 875 };

  it('converts screen points into the overlay window', () => {
    expect(skillAim({ x: -1000, y: 500 }, { x: -200, y: 125 }, overlay))
      .toEqual({ user: { x: 440, y: 475 }, target: { x: 1240, y: 100 } });
  });

  it('stops at the screen edge when the pointer is on another display', () => {
    expect(skillAim({ x: -1000, y: 500 }, { x: 900, y: 2000 }, overlay).target).toEqual({ x: 1440, y: 875 });
    expect(skillAim({ x: -1000, y: 500 }, { x: -3000, y: 0 }, overlay).target).toEqual({ x: 0, y: 0 });
  });
});
