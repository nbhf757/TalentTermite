import { describe, expect, it } from 'vitest';
import { onScreenSeconds } from './viewTimer';

describe('view timer', () => {
  it('adds finished stretches and the current one', () => {
    expect(onScreenSeconds(30_000, null, 0)).toBe(30);
    expect(onScreenSeconds(30_000, 1_000, 16_000)).toBe(45);
    expect(onScreenSeconds(0, 0, 400)).toBe(0);
  });
});
