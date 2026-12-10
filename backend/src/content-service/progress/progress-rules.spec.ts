import { describe, expect, it } from 'vitest';
import { chapterStage, orderChapters, pacePerWeek, type TreeNode, weeksLeft } from './progress-rules.js';

const node = (id: string, parentId: string | null, kind: string, number: number | null, position = 0): TreeNode => ({
  id,
  parentId,
  kind,
  number,
  position,
  title: id,
  slug: id,
});

describe('orderChapters', () => {
  it('recorre el temario en orden y da la sección de cada capítulo', () => {
    const nodes = [
      node('s2', null, 'section', 2),
      node('c3', 's2', 'chapter', 3),
      node('s1', null, 'section', 1),
      node('c2', 's1', 'chapter', 2),
      node('c1', 's1', 'chapter', 1),
    ];
    const ordered = orderChapters(nodes, ['chapter']);
    expect(ordered.map((c) => [c.node.id, c.section?.id])).toEqual([
      ['c1', 's1'],
      ['c2', 's1'],
      ['c3', 's2'],
    ]);
  });

  it('sin número ordena por posición, y un capítulo suelto no tiene sección', () => {
    const nodes = [node('b', null, 'chapter', null, 2), node('a', null, 'chapter', null, 1)];
    expect(orderChapters(nodes, ['chapter']).map((c) => [c.node.id, c.section])).toEqual([
      ['a', null],
      ['b', null],
    ]);
  });
});

describe('chapterStage', () => {
  it('leído manda sobre todo lo demás', () => {
    expect(chapterStage({ read: true, summary: null, sourceStatus: 'failed' })).toBe('read');
  });

  it('del procesamiento, la etapa más avanzada', () => {
    expect(chapterStage({ read: false, summary: 'approved', sourceStatus: 'approved' })).toBe('summarized');
    expect(chapterStage({ read: false, summary: 'draft', sourceStatus: 'processed' })).toBe('review');
    expect(chapterStage({ read: false, summary: null, sourceStatus: 'pending' })).toBe('queued');
    expect(chapterStage({ read: false, summary: null, sourceStatus: 'failed' })).toBe('failed');
    expect(chapterStage({ read: false, summary: null, sourceStatus: null })).toBe('none');
  });
});

describe('ritmo y estimación', () => {
  const now = new Date('2026-12-10T12:00:00Z');
  const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);

  it('cuenta solo las lecturas de las últimas 4 semanas', () => {
    expect(pacePerWeek([daysAgo(1), daysAgo(10), daysAgo(27), daysAgo(40)], now)).toBe(0.8);
    expect(pacePerWeek([daysAgo(40)], now)).toBeNull();
  });

  it('con menos de 3 lecturas en el período no hay ritmo (ni estimación)', () => {
    expect(pacePerWeek([daysAgo(1), daysAgo(2)], now)).toBeNull();
    expect(weeksLeft(447, pacePerWeek([daysAgo(1)], now))).toBeNull();
  });

  it('las semanas que faltan se redondean hacia arriba', () => {
    expect(weeksLeft(10, 3)).toBe(4);
    expect(weeksLeft(0, 3)).toBeNull();
    expect(weeksLeft(10, null)).toBeNull();
  });
});
