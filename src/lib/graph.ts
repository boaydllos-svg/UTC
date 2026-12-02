import type { ID, NodePosition, Project } from '../types';

export type EntityKind = 'character' | 'faction' | 'world' | 'event';

export const ENTITY_LABEL: Record<EntityKind, string> = {
  character: '人物',
  faction: '势力',
  world: '世界观',
  event: '事件',
};

export function kindOf(project: Project, id: ID): EntityKind | null {
  if (project.characters.some((c) => c.id === id)) return 'character';
  if (project.factions.some((f) => f.id === id)) return 'faction';
  if (project.worldEntries.some((w) => w.id === id)) return 'world';
  if (project.events.some((e) => e.id === id)) return 'event';
  return null;
}

export function nameOf(project: Project, id: ID): string {
  return (
    project.characters.find((c) => c.id === id)?.name ??
    project.factions.find((f) => f.id === id)?.name ??
    project.worldEntries.find((w) => w.id === id)?.name ??
    project.events.find((e) => e.id === id)?.title ??
    '（已删除）'
  );
}

/** 删除实体时清理通用关联与图谱位置（事件内部的 links 由调用方按需清理）。 */
export function dropEntityRefs(p: Project, id: ID): Pick<Project, 'links' | 'graphPositions'> {
  const positions = { ...p.graphPositions };
  delete positions[id];
  return {
    links: p.links.filter((l) => l.sourceId !== id && l.targetId !== id),
    graphPositions: positions,
  };
}

export function withoutEventLink<T extends { links: { targetId: ID }[] }>(e: T, id: ID): T {
  return e.links.some((l) => l.targetId === id) ? { ...e, links: e.links.filter((l) => l.targetId !== id) } : e;
}

/**
 * 自动布局：人物在内圈，势力在中圈，世界观词条在外圈，事件排在最外圈。
 * 简单可预期，便于作者再手动微调。
 */
export function radialLayout(project: Project, visible: Set<EntityKind>): Record<ID, NodePosition> {
  const all: [EntityKind, ID[]][] = [
    ['character', project.characters.map((c) => c.id)],
    ['faction', project.factions.map((f) => f.id)],
    ['world', project.worldEntries.map((w) => w.id)],
    ['event', project.events.map((e) => e.id)],
  ];
  const rings = all.filter(([kind, ids]) => visible.has(kind) && ids.length).map(([, ids]) => ({ ids }));

  const out: Record<ID, NodePosition> = {};
  let radius = 0;
  for (const ring of rings) {
    const n = ring.ids.length;
    // 让每个节点在圆周上至少有 ~190px 的弧长，避免重叠
    radius = Math.max(radius + 220, (n * 190) / (2 * Math.PI));
    if (n === 1) {
      out[ring.ids[0]] = { x: 0, y: 0 };
      radius = 0;
      continue;
    }
    ring.ids.forEach((id, i) => {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      out[id] = { x: Math.round(Math.cos(a) * radius), y: Math.round(Math.sin(a) * radius) };
    });
  }
  return out;
}
