import { describe, expect, it } from 'vitest';
import { chosenEducation, suggestedEducation, type EduItem } from './education';

const list: EduItem[] = [
  { id: 'a', title: 'Wood moisture', source: 'Clemson', topic: 'Wood moisture and dehumidifiers', item_names: ['Dehumidifier (with electrician)'], kind: 'pdf' },
  { id: 'b', title: 'Insulation', source: 'DOE', topic: 'Insulation and attic', item_names: ['Attic insulation'], kind: 'image' },
];
describe('educational content', () => {
  it('suggests items that go with the recommended work', () => {
    expect([...suggestedEducation(list, ['dehumidifier (with electrician)', 'Sump Pump'])]).toEqual(['a']);
  });
  it('keeps only ticked items that still exist, in list order', () => {
    expect(chosenEducation(list, ['b', 'gone', 'a']).map(e => e.id)).toEqual(['a', 'b']);
  });
});
