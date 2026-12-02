import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  ConnectionMode,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Panel,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useConnection,
  useNodesInitialized,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import { useCurrentProject, useStore } from '../store';
import { LinkModal } from '../components/LinkModal';
import { Avatar } from './CharactersView';
import { ENTITY_LABEL, kindOf, nameOf, radialLayout, type EntityKind } from '../lib/graph';
import { includesQuery, uid } from '../lib/utils';
import type { ModuleKey } from '../navigation';
import {
  APPEARANCE_STATUS_LABEL,
  EVENT_KIND_LABEL,
  type Character,
  type Faction,
  type NodePosition,
  type TimelineEvent,
  type WorldEntry,
} from '../types';

const KIND_MODULE: Record<EntityKind, ModuleKey> = {
  character: 'characters',
  faction: 'factions',
  world: 'world',
  event: 'timeline',
};
const KIND_ICON: Record<EntityKind, string> = { character: '🧑', faction: '🏰', world: '🌍', event: '🕰️' };

const PRESETS: Record<string, string[]> = {
  'character-character': ['父母', '子女', '兄弟姐妹', '配偶', '恋人', '挚友', '师徒', '同僚', '宿敌', '仇人', '上下级'],
  'character-faction': ['成员', '领袖', '叛离', '敌对'],
  'faction-faction': ['同盟', '附庸', '中立', '竞争', '敌对', '战争'],
  default: ['持有', '位于', '来源', '守护', '追寻', '关联'],
};

/* ---------- 节点 ---------- */

type CharNode = Node<{ character: Character; dim: boolean; hit: boolean }, 'character'>;
type FactionNode = Node<{ faction: Faction; members: number; dim: boolean; hit: boolean }, 'faction'>;
type WorldNode = Node<{ entry: WorldEntry; category: string; dim: boolean; hit: boolean }, 'world'>;
type EventNode = Node<{ event: TimelineEvent; dim: boolean; hit: boolean }, 'event'>;
type GraphNode = CharNode | FactionNode | WorldNode | EventNode;

function cls(base: string, d: { dim: boolean; hit: boolean }, selected?: boolean) {
  return `${base}${d.dim ? ' is-dim' : ''}${d.hit ? ' is-hit' : ''}${selected ? ' is-selected' : ''}`;
}

/** 左右两个小圆点用于拖出连线；连线进行中时整块节点成为可释放区域。 */
export function Handles() {
  const { inProgress } = useConnection();
  return (
    <>
      <Handle type="target" position={Position.Left} className="g-handle" />
      <Handle type="source" position={Position.Right} className="g-handle" />
      <Handle
        type="target"
        id="area"
        position={Position.Left}
        isConnectableStart={false}
        className={`g-drop-area${inProgress ? ' is-on' : ''}`}
      />
    </>
  );
}

function CharacterNodeView({ data, selected }: NodeProps<CharNode>) {
  const c = data.character;
  return (
    <div className={cls(`g-node g-char status-${c.appearanceStatus}`, data, selected)}>
      <Handles />
      <Avatar character={c} size={44} />
      <div className="g-node-text">
        <div className="g-node-title">{c.name || '（未命名）'}</div>
        <div className="g-node-sub">
          {c.appearanceStatus !== 'appeared' ? APPEARANCE_STATUS_LABEL[c.appearanceStatus] : c.tags[0] ?? ''}
        </div>
      </div>
    </div>
  );
}

function FactionNodeView({ data, selected }: NodeProps<FactionNode>) {
  return (
    <div className={cls('g-node g-faction', data, selected)}>
      <Handles />
      <span className="g-icon">🏰</span>
      <div className="g-node-text">
        <div className="g-node-title">{data.faction.name || '（未命名）'}</div>
        <div className="g-node-sub">{[data.faction.type, `${data.members} 名成员`].filter(Boolean).join(' · ')}</div>
      </div>
    </div>
  );
}

function WorldNodeView({ data, selected }: NodeProps<WorldNode>) {
  return (
    <div className={cls('g-node g-world', data, selected)}>
      <Handles />
      <span className="g-icon">{data.category === '地点' ? '📍' : data.category === '物品' ? '📦' : '📜'}</span>
      <div className="g-node-text">
        <div className="g-node-title">{data.entry.name || '（未命名）'}</div>
        <div className="g-node-sub">{data.category}</div>
      </div>
    </div>
  );
}

function EventNodeView({ data, selected }: NodeProps<EventNode>) {
  const e = data.event;
  return (
    <div className={cls(`g-node g-event kind-${e.kind}`, data, selected)}>
      <Handles />
      <span className="g-icon">🕰️</span>
      <div className="g-node-text">
        <div className="g-node-title">{e.title || '（未命名）'}</div>
        <div className="g-node-sub">{[e.time, EVENT_KIND_LABEL[e.kind]].filter(Boolean).join(' · ')}</div>
      </div>
    </div>
  );
}

const nodeTypes = {
  character: CharacterNodeView,
  faction: FactionNodeView,
  world: WorldNodeView,
  event: EventNodeView,
};

/* ---------- 连线数据 ---------- */

type EdgeMeta =
  | { kind: 'rel'; charId: string; idx: number; type: string; note: string }
  | { kind: 'fac'; charId: string; factionId: string }
  | { kind: 'frel'; factionId: string; idx: number; type: string }
  | { kind: 'evc'; eventId: string; charId: string }
  | { kind: 'evl'; eventId: string; locId: string }
  | { kind: 'link'; linkId: string; type: string; note: string };

/* ---------- 主视图 ---------- */

function GraphInner({ onNavigate }: { onNavigate: (module: ModuleKey, id: string) => void }) {
  const project = useCurrentProject();
  const { updateCurrent } = useStore();
  const { fitView } = useReactFlow();
  const [visible, setVisible] = useState<Set<EntityKind>>(new Set(['character', 'faction', 'world']));
  const [query, setQuery] = useState('');
  const [pending, setPending] = useState<{ source: string; target: string } | null>(null);
  const [editing, setEditing] = useState<{ id: string; meta: EdgeMeta } | null>(null);

  const toggleKind = (k: EntityKind) =>
    setVisible((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });

  // 没有保存位置的节点使用自动布局作为初始位置
  const fallback = useMemo(() => radialLayout(project, new Set<EntityKind>(['character', 'faction', 'world', 'event'])), [project]);
  const posOf = useCallback(
    (id: string): NodePosition => project.graphPositions[id] ?? fallback[id] ?? { x: 0, y: 0 },
    [project.graphPositions, fallback],
  );

  const derived = useMemo<GraphNode[]>(() => {
    const q = query.trim();
    const flags = (texts: (string | undefined)[]) => {
      const hit = !!q && texts.some((t) => includesQuery(t, q));
      return { hit, dim: !!q && !hit };
    };
    const out: GraphNode[] = [];
    if (visible.has('character'))
      project.characters.forEach((c) =>
        out.push({
          id: c.id,
          type: 'character',
          position: posOf(c.id),
          data: { character: c, ...flags([c.name, ...c.aliases, ...c.tags]) },
        }),
      );
    if (visible.has('faction'))
      project.factions.forEach((f) =>
        out.push({
          id: f.id,
          type: 'faction',
          position: posOf(f.id),
          data: { faction: f, members: f.memberIds.length, ...flags([f.name, f.type]) },
        }),
      );
    if (visible.has('world'))
      project.worldEntries.forEach((w) =>
        out.push({
          id: w.id,
          type: 'world',
          position: posOf(w.id),
          data: {
            entry: w,
            category: project.worldCategories.find((c) => c.id === w.categoryId)?.name ?? '未分类',
            ...flags([w.name, ...w.tags]),
          },
        }),
      );
    if (visible.has('event'))
      project.events.forEach((e) =>
        out.push({ id: e.id, type: 'event', position: posOf(e.id), data: { event: e, ...flags([e.title, e.time]) } }),
      );
    return out;
  }, [project, visible, query, posOf]);

  const [nodes, setNodes, onNodesChange] = useNodesState<GraphNode>(derived);
  const initialized = useNodesInitialized();
  const fitted = useRef(false);
  useEffect(() => {
    if (initialized && !fitted.current) {
      fitted.current = true;
      window.requestAnimationFrame(() => void fitView({ padding: 0.28 }));
    }
  }, [initialized, fitView]);
  useEffect(() => {
    setNodes((prev) => {
      const prevById = new Map(prev.map((n) => [n.id, n]));
      return derived.map((n) => {
        const p = prevById.get(n.id);
        return p ? ({ ...n, position: p.position, measured: p.measured } as GraphNode) : n;
      });
    });
  }, [derived, setNodes]);

  const edges = useMemo<Edge[]>(() => {
    const shown = new Set(derived.map((n) => n.id));
    const list: Edge[] = [];
    const push = (id: string, source: string, target: string, label: string, meta: EdgeMeta, className = '') => {
      if (!shown.has(source) || !shown.has(target)) return;
      const dim = query.trim() && !derived.some((n) => (n.id === source || n.id === target) && n.data.hit);
      list.push({
        id,
        source,
        target,
        label,
        data: meta,
        className: `g-edge g-edge-${meta.kind}${dim ? ' is-dim' : ''} ${className}`,
        markerEnd: meta.kind === 'fac' || meta.kind === 'evc' || meta.kind === 'evl' ? undefined : { type: MarkerType.ArrowClosed },
      });
    };
    project.characters.forEach((c) => {
      c.relations.forEach((r, idx) =>
        push(`rel:${c.id}:${idx}`, c.id, r.targetId, r.type || '关系', { kind: 'rel', charId: c.id, idx, type: r.type, note: r.note }),
      );
      c.factionIds.forEach((f) =>
        push(`fac:${c.id}:${f}`, c.id, f, project.factions.find((x) => x.id === f)?.leaderId === c.id ? '领袖' : '成员', {
          kind: 'fac',
          charId: c.id,
          factionId: f,
        }),
      );
    });
    project.factions.forEach((f) =>
      f.relations.forEach((r, idx) =>
        push(`frel:${f.id}:${idx}`, f.id, r.targetId, r.type || '关系', { kind: 'frel', factionId: f.id, idx, type: r.type }),
      ),
    );
    project.events.forEach((e) => {
      e.characterIds.forEach((c) => push(`evc:${e.id}:${c}`, e.id, c, '参与', { kind: 'evc', eventId: e.id, charId: c }));
      e.locationIds.forEach((l) => push(`evl:${e.id}:${l}`, e.id, l, '发生于', { kind: 'evl', eventId: e.id, locId: l }));
    });
    project.links.forEach((l) =>
      push(`link:${l.id}`, l.sourceId, l.targetId, l.type || '关联', { kind: 'link', linkId: l.id, type: l.type, note: l.note }),
    );
    return list;
  }, [project, derived, query]);

  /* ---- 交互 ---- */

  const onNodeDragStop = useCallback(
    (_: unknown, node: Node) =>
      updateCurrent((p) => ({
        graphPositions: { ...p.graphPositions, [node.id]: { x: Math.round(node.position.x), y: Math.round(node.position.y) } },
      })),
    [updateCurrent],
  );

  const onConnect = useCallback((c: Connection) => {
    if (c.source && c.target && c.source !== c.target) setPending({ source: c.source, target: c.target });
  }, []);

  const pairKey = (a: EntityKind, b: EntityKind) => {
    const k = `${a}-${b}`;
    const r = `${b}-${a}`;
    return PRESETS[k] ? k : PRESETS[r] ? r : 'default';
  };

  const createLink = (source: string, target: string, type: string, note: string) => {
    const sk = kindOf(project, source);
    const tk = kindOf(project, target);
    if (!sk || !tk) return;
    updateCurrent((p) => {
      if (sk === 'character' && tk === 'character')
        return {
          characters: p.characters.map((c) =>
            c.id === source ? { ...c, relations: [...c.relations, { targetId: target, type, note }] } : c,
          ),
        };
      if ((sk === 'character' && tk === 'faction') || (sk === 'faction' && tk === 'character')) {
        const charId = sk === 'character' ? source : target;
        const factionId = sk === 'faction' ? source : target;
        const asLeader = type === '领袖';
        return {
          characters: p.characters.map((c) =>
            c.id === charId && !c.factionIds.includes(factionId) ? { ...c, factionIds: [...c.factionIds, factionId] } : c,
          ),
          factions: p.factions.map((f) =>
            f.id === factionId
              ? {
                  ...f,
                  memberIds: f.memberIds.includes(charId) ? f.memberIds : [...f.memberIds, charId],
                  leaderId: asLeader ? charId : f.leaderId,
                }
              : f,
          ),
        };
      }
      if (sk === 'faction' && tk === 'faction')
        return {
          factions: p.factions.map((f) => (f.id === source ? { ...f, relations: [...f.relations, { targetId: target, type }] } : f)),
        };
      if (sk === 'event' && tk === 'character')
        return { events: p.events.map((e) => (e.id === source ? { ...e, characterIds: [...new Set([...e.characterIds, target])] } : e)) };
      if (sk === 'event' && tk === 'world')
        return { events: p.events.map((e) => (e.id === source ? { ...e, locationIds: [...new Set([...e.locationIds, target])] } : e)) };
      return { links: [...p.links, { id: uid(), sourceId: source, targetId: target, type, note }] };
    });
  };

  const updateEdge = (meta: EdgeMeta, type: string | null, note: string) =>
    updateCurrent((p) => {
      switch (meta.kind) {
        case 'rel':
          return {
            characters: p.characters.map((c) =>
              c.id !== meta.charId
                ? c
                : {
                    ...c,
                    relations:
                      type === null
                        ? c.relations.filter((_, i) => i !== meta.idx)
                        : c.relations.map((r, i) => (i === meta.idx ? { ...r, type, note } : r)),
                  },
            ),
          };
        case 'frel':
          return {
            factions: p.factions.map((f) =>
              f.id !== meta.factionId
                ? f
                : {
                    ...f,
                    relations:
                      type === null
                        ? f.relations.filter((_, i) => i !== meta.idx)
                        : f.relations.map((r, i) => (i === meta.idx ? { ...r, type } : r)),
                  },
            ),
          };
        case 'link':
          return {
            links:
              type === null
                ? p.links.filter((l) => l.id !== meta.linkId)
                : p.links.map((l) => (l.id === meta.linkId ? { ...l, type, note } : l)),
          };
        case 'fac':
          if (type !== null) return {};
          return {
            characters: p.characters.map((c) =>
              c.id === meta.charId ? { ...c, factionIds: c.factionIds.filter((f) => f !== meta.factionId) } : c,
            ),
            factions: p.factions.map((f) =>
              f.id === meta.factionId
                ? { ...f, memberIds: f.memberIds.filter((m) => m !== meta.charId), leaderId: f.leaderId === meta.charId ? null : f.leaderId }
                : f,
            ),
          };
        case 'evc':
          if (type !== null) return {};
          return { events: p.events.map((e) => (e.id === meta.eventId ? { ...e, characterIds: e.characterIds.filter((c) => c !== meta.charId) } : e)) };
        case 'evl':
          if (type !== null) return {};
          return { events: p.events.map((e) => (e.id === meta.eventId ? { ...e, locationIds: e.locationIds.filter((l) => l !== meta.locId) } : e)) };
      }
    });

  const autoLayout = () => {
    const pos = radialLayout(project, visible);
    updateCurrent((p) => ({ graphPositions: { ...p.graphPositions, ...pos } }));
    setNodes((prev) => prev.map((n) => (pos[n.id] ? { ...n, position: pos[n.id] } : n)));
    window.setTimeout(() => void fitView({ padding: 0.28, duration: 400 }), 50);
  };

  const pendingKinds = pending && ([kindOf(project, pending.source), kindOf(project, pending.target)] as [EntityKind, EntityKind]);
  const editableType = editing && (editing.meta.kind === 'rel' || editing.meta.kind === 'frel' || editing.meta.kind === 'link');

  return (
    <div className="flow-wrap graph-wrap">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onNodeDragStop={onNodeDragStop}
        onConnect={onConnect}
        onNodeDoubleClick={(_, n) => {
          const k = kindOf(project, n.id);
          if (k) onNavigate(KIND_MODULE[k], n.id);
        }}
        onEdgeDoubleClick={(_, e) => setEditing({ id: e.id, meta: e.data as EdgeMeta })}
        connectionMode={ConnectionMode.Loose}
        fitViewOptions={{ padding: 0.2, maxZoom: 1 }}
        minZoom={0.1}
        maxZoom={2}
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={24} />
        <Controls showInteractive={false} />
        <MiniMap
          pannable
          zoomable
          className="g-minimap"
          nodeColor={(n) => ({ character: '#4f6df5', faction: '#c0392b', world: '#2e9e6b', event: '#8f6cf0' })[n.type ?? ''] ?? '#999'}
        />
        <Panel position="top-left" className="graph-toolbar">
          {(Object.keys(ENTITY_LABEL) as EntityKind[]).map((k) => (
            <button key={k} className={`pill${visible.has(k) ? ' is-active' : ''}`} onClick={() => toggleKind(k)}>
              {KIND_ICON[k]} {ENTITY_LABEL[k]}
            </button>
          ))}
          <input className="input graph-search" placeholder="搜索高亮…" value={query} onChange={(e) => setQuery(e.target.value)} />
          <button className="btn btn-sm" onClick={autoLayout}>
            自动布局
          </button>
          <button className="btn btn-sm" onClick={() => void fitView({ padding: 0.28, duration: 300 })}>
            适应窗口
          </button>
        </Panel>
        <Panel position="bottom-left" className="flow-hint">
          拖动节点可保存位置 · 从节点右侧圆点拖到另一节点即建立关系 · 双击节点打开编辑 · 双击连线修改/删除
        </Panel>
      </ReactFlow>

      {pending && pendingKinds && (
        <LinkModal
          title="建立关系"
          description={`${KIND_ICON[pendingKinds[0]]} ${nameOf(project, pending.source)} → ${KIND_ICON[pendingKinds[1]]} ${nameOf(project, pending.target)}`}
          presets={PRESETS[pairKey(pendingKinds[0], pendingKinds[1])]}
          initialNote={pendingKinds[0] === 'character' && pendingKinds[1] === 'character' ? '' : undefined}
          onSubmit={(type, note) => {
            createLink(pending.source, pending.target, type || '关联', note);
            setPending(null);
          }}
          onClose={() => setPending(null)}
        />
      )}
      {editing && (
        <LinkModal
          title={editableType ? '编辑关系' : '删除关联'}
          description={
            editableType
              ? undefined
              : '这条连线由“所属势力 / 事件参与人 / 事件地点”自动生成，只能删除；如需修改请到对应模块编辑。'
          }
          presets={editableType ? PRESETS[editing.meta.kind === 'frel' ? 'faction-faction' : editing.meta.kind === 'rel' ? 'character-character' : 'default'] : []}
          initialType={'type' in editing.meta ? editing.meta.type : ''}
          initialNote={'note' in editing.meta ? editing.meta.note : undefined}
          onSubmit={(type, note) => {
            if (editableType) updateEdge(editing.meta, type || '关联', note);
            setEditing(null);
          }}
          onDelete={() => {
            updateEdge(editing.meta, null, '');
            setEditing(null);
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

export function GraphView(props: { onNavigate: (module: ModuleKey, id: string) => void }) {
  return (
    <ReactFlowProvider>
      <GraphInner {...props} />
    </ReactFlowProvider>
  );
}
