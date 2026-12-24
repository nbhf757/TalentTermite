// Real-shaped drawings for the 3D tests, with nothing that says whose house it is.
import type { Section } from './footprint';
import type { Mark } from './crewMarks';
import type { LineIn } from './crawl3d';

/** "36@90 16@0" -> walls; "beam:0,0 5,0|size=6x6x8" -> marks, ids m1, m2, … */
const walls = (s: string) => s.split(' ').map(w => { const [l, d] = w.split('@').map(Number); return { lengthFt: l, dirDeg: d }; });
const marks = (s: string, id: string) => (s ? s.split('; ').map((m, i) => {
  const [a, ...rest] = m.split('|'), [kind, pts] = a.split(':');
  return { id: `${id}${i + 1}`, kind, pts: pts.split(' ').map(p => { const [x, y] = p.split(',').map(Number); return { x, y }; }), ...Object.fromEntries(rest.map(r => r.split('='))) } as unknown as Mark;
}) : []);
const section = (id: string, w: string, m = '', more: Partial<Section> = {}) => ({ id, label: 'Main house', areaType: 'crawlspace', includeInTotals: true, walls: walls(w), marks: marks(m, id), ...more }) as Section;
const lines = (pkg: string, ...names: [string, number][]): LineIn[] => names.map(([name, qty]) => ({ name, scope: `${name} (${qty})`, qty, pkg }));

/** Main house and addition in one outline that crosses back on itself: 42 x 22 + 16 x 14 + 42 x 12 = 1,652 sq ft. */
export const HOUSE_AND_ADDITION = {
  sections: [section('a', '36@90 16@0 14@270 26@0 22@270 42@180 12@270 42@0 12@90',
    'door:-0.9,9.4; access:0.3,-2.7|note=Crawlspace access to addition.; joist:12.2,0 12.2,7.8; joist:15.1,0 15,8.2; joist:13.7,2.3 13.6,8.4; pier:13.7,1.8; pier:37.9,16.1; pier:31,16.3; pier:24.8,16.3; beam:24.8,16.3 31.1,16.3; beam:37.9,16.1 31,16.3; pier:23.5,14.8; pier:20.8,14.9; beam:20.8,14.9 23.8,14.9; vapor:23.9,4.9; vapor:26.1,-6.3; dehu:20,3.5; rot:6.6,5.6; rot:34.2,4.3; rot:8.4,26.1; rot:10.2,16.2; rot:30.3,19.6; rot:28.2,12.1; beam:35.6,10.9 31.7,10.9|work=replace; damage:13,3.5|note=Subfloor damage. Top down remove/replace.|size=Moisture damage')],
  lines: [
    ...lines('structural', ['Floor Joist 2x8x12', 2], ['Floor Joist 2x8x10', 1], ['Beam', 1], ['Supplemental Beam (6x6x8)', 3], ['Subfloor Remove & Replace (top down)', 50], ['Strong Post', 6], ['New Crawl Door', 1]),
    ...lines('moisture', ['Vapor Barrier (10 mil), taped seams', 1652], ['Dehumidifier (no outlet needed)', 1], ['Crawl Space Insulation Removal', 1652], ['Fungus/Beetle Treatment', 1652], ['YCS Wood Cleaner', 1652])],
};
/** Standing water and old one-tap joists; sold as a full encapsulation. */
export const WET_CRAWL = {
  sections: [section('b', '61@0 29@90 32@180 5@90 13@180 6@270 16@180 28@270',
    'door:48,0; pier:5.1,6.3; pier:13.7,6; pier:22.6,6.7; pier:31.9,6.8; pier:45,7.8; joist:5.7,5.7; joist:6.1,0.1; drain:1.2,1.1 60.5,1.1 60,27.6; beam:14,0 15.4,5|size=6x6x8; rot:28.1,14.3; water:54.5,10.1; water:45.4,19; water:38.7,26.3; beam:27.3,8.1 28.1,2.1; text:-32.4,21.5|note=More evidence on outside; exclusion:-1.9,7.9; door:38.9,0.2')],
  lines: lines('moisture', ['Full Encapsulation (no foam board insulation)', 1818]),
};
/** Four sections, some left open, with vents, a sill plate and three subfloor repairs. */
export const FOUR_SECTIONS = {
  sections: [section('c', '37@180 11@90 7@180 18@90 22@0 7@90 18@0 7@270 10@0 29@270 6@180',
    'door:-43.8,18.8; access:-27.2,0.2|note=Crawlspace door. Install new door; access:-6.6,0.2|note=Cut out and install new door; joist:-22.3,0.4 -22.3,11.2; joist:-24.6,0.5 -24.9,11.5; joist:-26.5,0 -26.7,11.9; joist:-28.8,0.7 -28.8,11.7; joist:-30.4,0 -30.6,12; damaged_lumber:-28.8,0 -20.9,0|note=Damaged Sill Plate; repair:-31.4,3.6|note=Subfloor Top-Down Remove/Replace; repair:-27.4,4.7|note=Subfloor Top-Down Remove/Replace; repair:-23.5,4.5|note=Subfloor Top-Down Remove/Replace; water:-35.7,6.1|note=Standing water; water:-2.1,8.9|note=Standing water; termite_damage:-14.4,29.2|note=Termite damaged beam; termite:-20.1,20.3|note=Termite shelter tube; dehu:-26.1,17.9; vent_cover:-39,28.8; vent_cover:-28.9,28; vent_cover:-14.2,37.5; vent_cover:-1.5,-0.1; vent_cover:-15.2,0.3; vent_cover:-34.2,0.5; vapor:-7.7,12.6; vapor:-34.2,15.7; rot:-9,9.8; rot:-31.6,14.8; exclusion:-37.1,3.1'),
  section('d', '7@90 10@180', '', { label: 'Section 2', origin: { x: 6, y: 29 } }), section('e', '32@270 17@0 41@90 11@180', '', { label: 'Section 3', origin: { x: 0, y: 0 } }), section('f', '10@0 20@270 10@180 20@90', '', { label: 'Section 4', origin: { x: 6, y: 29 } })],
  lines: [
    ...lines('structural', ['Floor Joist 2x8x12', 5], ['New Crawl Door Access (cut in)', 1], ['New Crawl Door', 1], ['Band Board (minimum 3 sections)', 5], ['Subfloor Remove & Replace (top down)', 90], ['Sill Plate (under 8 ft)', 1]),
    ...lines('moisture', ['Fungus/Beetle Treatment', 2404], ['Vapor Barrier (10 mil), taped seams', 2404], ['Vent Covers', 5], ['YCS Wood Cleaner', 2404], ['Dehumidifier (with electrician)', 1]), ...lines('exterior', ['Exclusion (seal entry point)', 1])],
};
/** A main beam the length of the house, six masonry piers and rows of joists; barrier sold for part of the floor. */
const row = (n: number, y: number, a: number, b: number) => Array.from({ length: n }, (_, i) => `joist:${a},${y + i * 2} ${b},${y + i * 2}`).join('; ');
export const NEW_FRAMING = {
  sections: [section('g', '20@90 14@0 4@90 24@0 38@270 23@180 14@90 15@180', 'termite_damage:8.2,2.1; termite_damage:23.4,5.7; rot:15,-2.3; rot:15,-0.3; rot:15.3,1.7; rot:15.4,3.2; rot:15.2,5.2; rot:15.2,7.6'),
    section('h', '14@270 15@0 14@90 15@180', `door:10.6,0.1; repair:12.3,0|note=Damaged band board; ${row(18, -14, 38, 27.5)}; ${row(16, -9.5, 15, 26.6)}; beam:27.2,-13.7 27.2,23.9; pier:27.3,-13.9; pier:27.2,24.2; pier:27.2,7.5; pier:27.2,1.3; pier:27.2,-6.4; pier:27.2,15.2`, { label: 'Deck', origin: { x: 0, y: 0 } })],
  lines: [...lines('structural', ['Floor Joist 2x8x12', 41], ['Pull Permit', 1], ['Pier Modification / Rebuild', 6], ['Beam', 5], ['New Crawl Door with Frame / Custom', 1], ['Band Board (minimum 3 sections)', 7], ['Misc Hourly Work', 4]),
    ...lines('termite', ['Sentricon (no active termites)', 1]), ...lines('moisture', ['Vapor Barrier (10 mil), taped seams', 1108], ['Fungus/Beetle Treatment', 1388], ['Crawl Space Insulation Removal', 280])],
};
export const DOOR_ONLY = { sections: [section('i', '40@0 25@90 40@180 25@270', 'door:10,0')], lines: lines('moisture', ['Vapor Barrier (10 mil), taped seams', 1000]) };
