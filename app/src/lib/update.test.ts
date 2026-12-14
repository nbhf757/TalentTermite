import { describe, expect, it } from 'vitest';
import { bundleIn } from './update';

describe('bundleIn', () => {
  it('finds the hashed main script in a built index.html', () => {
    const html = '<head><script type="module" crossorigin src="/assets/index-BWWkMsl2.js"></script><link rel="stylesheet" href="/assets/index-X.css"></head>';
    expect(bundleIn(html)).toBe('/assets/index-BWWkMsl2.js');
  });
  it('returns null for the dev index.html', () => {
    expect(bundleIn('<script type="module" src="/src/main.tsx"></script>')).toBeNull();
  });
});
