import { describe, expect, it } from 'vitest';
import { audienceText, clock, fileProblem, findVideos, moveUp, type HelpVideo } from './helpVideos';

const v = (id: string, sort: number, title = id): HelpVideo => ({ id, title, about: 'Draw and price a job', roles: [], file_path: `${id}.mp4`, link: null, seconds: 97, sort, active: true });

describe('help videos', () => {
  it('shows the length and who it is for', () => {
    expect([clock(97), clock(59.7), clock(null)]).toEqual(['1:37', '1:00', '']);
    expect(audienceText([])).toBe('Everyone');
    expect(audienceText(['rep', 'office', 'manager'])).toBe('Sales reps, Office and managers');
  });
  it('searches title and description', () => {
    expect(findVideos([v('a', 0, 'Build a proposal'), v('b', 1, '3D')], 'price proposal').map(x => x.id)).toEqual(['a']);
  });
  it('refuses the wrong type and files over 50 MB', () => {
    expect(fileProblem({ name: 'x.pdf', type: 'application/pdf', size: 1 })).toMatch(/MP4/);
    expect(fileProblem({ name: 'x.mov', type: 'video/quicktime', size: 60 * 1048576 })).toMatch(/60 MB/);
    expect(fileProblem({ name: 'IMG_1.MOV', type: '', size: 1000 })).toBeNull();
  });
  it('moves a video up, even when sort numbers repeat', () => {
    expect(moveUp([v('a', 0), v('b', 1), v('c', 2)], 'c')).toEqual([{ id: 'c', sort: 1 }, { id: 'b', sort: 2 }]);
    expect(moveUp([v('a', 0), v('b', 0)], 'b')).toEqual([{ id: 'a', sort: 1 }]);
    expect(moveUp([v('a', 0)], 'a')).toEqual([]);
  });
});
