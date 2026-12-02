import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  ConnectionMode,
  Controls,
  MarkerType,
  MiniMap,
  Panel,
  ReactFlow,
  ReactFlowProvider,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import { useCurrentProject, useStore } from '../store';
import { LinkModal } from '../components/LinkModal';
import { Handles } from './GraphView';
import { uid } from '../lib/utils';
import { EVENT_KIND_LABEL, IMPORTANCE_LABEL, type TimelineEvent } from '../types';

const MAIN_TRACK = '主线';
const COL_W = 250;
const LANE_H = 170;
const LANE_LABEL_W = 110;
const EVENT_LINK_PRESETS = ['导致', '伏笔', '呼应', '回收', '并行', '对照'];

type EventNodeData = { event: TimelineEvent; chars: string[]; places: string[] };
type EventNode = Node<EventNodeData, 'event'>;
type LaneNode = Node<{ label: string; width: number }, 'lane'>;
type AxisNode = EventNode | LaneNode;

function EventCard({ data, selected }: NodeProps<EventNode>) {
  const { event: e, chars, places } = data;
  return (
    <div className={`axis-card kind-${e.kind} importance-${e.importance}${selected ? ' is-selected' : ''}`}>
      <Handles />
      <div className="axis-card-head">
        <span className="axis-time">{e.time || '未设定时间'}</span>
        <span className={`badge badge-kind-${e.kind}`}>{EVENT_KIND_LABEL[e.kind]}</span>
        {e.importance === 'high' && <span className="badge badge-high">{IMPORTANCE_LABEL.high}</span>}
      </div>
      <div className="axis-title">{e.title || '（未命名事件）'}</div>
      {(chars.length > 0 || places.length > 0) && (
        <div className="axis-meta">
          {chars.slice(0, 3).join('、')}
          {chars.length > 3 && ` 等${chars.length}人`}
          {places.length > 0 && ` · 📍${places[0]}`}
        </div>
      )}
    </div>
  );
}

function LaneBand({ data }: NodeProps<LaneNode>) {
  return (
    <div className="axis-lane" style={{ width: data.width, height: LANE_H }}>
      <span className="axis-lane-label">{data.label}</span>
    </div>
  );
}

const nodeTypes = { event: EventCard, lane: LaneBand };

function AxisInner({ onOpen }: { onOpen: (id: string) => void }) {
  const project = useCurrentProject();
  const { updateCurrent } = useStore();
  const { fitView, setViewport, getViewport } = useReactFlow();
  const wrapRef = useRef<HTMLDivElement>(null);
  const [pendingLink, setPendingLink] = useState<{ source: string; target: string } | null>(null);
  const [editingEdge, setEditingEdge] = useState<{ source: string; linkId: string; type: string } | null>(null);

  const lanes = useMemo(() => {
    const seen: string[] = [];
    project.events.forEach((e) => {
      const t = e.track || MAIN_TRACK;
      if (!seen.includes(t)) seen.push(t);
    });
    if (!seen.includes(MAIN_TRACK)) seen.unshift(MAIN_TRACK);
    return seen;
  }, [project.events]);

  const width = LANE_LABEL_W + Math.max(project.events.length, 1) * COL_W + 60;

  const derived = useMemo<AxisNode[]>(() => {
    const nameOf = (id: string) => project.characters.find((c) => c.id === id)?.name;
    const placeOf = (id: string) => project.worldEntries.find((w) => w.id === id)?.name;
    const laneNodes: LaneNode[] = lanes.map((label, i) => ({
      id: `lane:${label}`,
      type: 'lane',
      position: { x: 0, y: i * LANE_H },
      data: { label, width },
      draggable: false,
      selectable: false,
      connectable: false,
      zIndex: -1,
    }));
    const eventNodes: EventNode[] = project.events.map((e, i) => ({
      id: e.id,
      type: 'event',
      position: { x: LANE_LABEL_W + i * COL_W, y: lanes.indexOf(e.track || MAIN_TRACK) * LANE_H + 22 },
      data: {
        event: e,
        chars: e.characterIds.map(nameOf).filter((x): x is string => !!x),
        places: e.locationIds.map(placeOf).filter((x): x is string => !!x),
      },
    }));
    return [...laneNodes, ...eventNodes];
  }, [project, lanes, width]);

  const [nodes, setNodes, onNodesChange] = useNodesState<AxisNode>(derived);
  useEffect(() => setNodes(derived), [derived, setNodes]);

  const edges = useMemo<Edge[]>(
    () =>
      project.events.flatMap((e) =>
        e.links.map((l) => ({
          id: l.id,
          source: e.id,
          target: l.targetId,
          label: l.type,
          type: 'default',
          zIndex: 10,
          labelBgPadding: [6, 3] as [number, number],
          labelBgBorderRadius: 6,
          markerEnd: { type: MarkerType.ArrowClosed },
          className: 'axis-edge',
          data: { source: e.id, linkId: l.id, type: l.type },
        })),
      ),
    [project.events],
  );

  /** 拖放结束：按 x 重新排序，按 y 决定泳道。 */
  const onNodeDragStop = useCallback(
    (_: unknown, node: Node) => {
      if (node.type !== 'event') return;
      const laneIdx = Math.min(lanes.length - 1, Math.max(0, Math.floor((node.position.y + 60) / LANE_H)));
      const newTrack = lanes[laneIdx] === MAIN_TRACK ? '' : lanes[laneIdx];
      const xOf = new Map(nodes.filter((n) => n.type === 'event').map((n) => [n.id, n.position.x]));
      xOf.set(node.id, node.position.x);
      updateCurrent((p) => {
        const ordered = [...p.events].sort((a, b) => (xOf.get(a.id) ?? 0) - (xOf.get(b.id) ?? 0));
        return { events: ordered.map((e) => (e.id === node.id ? { ...e, track: newTrack } : e)) };
      });
      setNodes(derived);
    },
    [lanes, nodes, updateCurrent, setNodes, derived],
  );

  /** 让全部泳道刚好占满高度，水平方向保持当前位置。 */
  const fitHeight = () => {
    const h = wrapRef.current?.clientHeight ?? 600;
    const zoom = Math.min(1.2, Math.max(0.2, (h - 24) / (lanes.length * LANE_H)));
    const { x } = getViewport();
    void setViewport({ x: Math.min(16, x), y: 12, zoom }, { duration: 300 });
  };

  const onConnect = useCallback((c: Connection) => {
    if (c.source && c.target && c.source !== c.target) setPendingLink({ source: c.source, target: c.target });
  }, []);

  const writeLink = (source: string, target: string, type: string) =>
    updateCurrent((p) => ({
      events: p.events.map((e) =>
        e.id === source ? { ...e, links: [...e.links, { id: uid(), targetId: target, type }] } : e,
      ),
    }));
  const patchLink = (source: string, linkId: string, type: string | null) =>
    updateCurrent((p) => ({
      events: p.events.map((e) =>
        e.id === source
          ? {
              ...e,
              links:
                type === null
                  ? e.links.filter((l) => l.id !== linkId)
                  : e.links.map((l) => (l.id === linkId ? { ...l, type } : l)),
            }
          : e,
      ),
    }));

  return (
    <div className="flow-wrap axis-wrap" ref={wrapRef}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onNodeDragStop={onNodeDragStop}
        onConnect={onConnect}
        onNodeClick={(_, n) => n.type === 'event' && onOpen(n.id)}
        onEdgeDoubleClick={(_, e) => setEditingEdge(e.data as { source: string; linkId: string; type: string })}
        connectionMode={ConnectionMode.Loose}
        defaultViewport={{ x: 16, y: 16, zoom: 0.85 }}
        panOnScroll
        minZoom={0.2}
        maxZoom={1.5}
        nodesConnectable
        elevateNodesOnSelect
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={24} />
        <Controls showInteractive={false} showFitView={false} />
        <MiniMap pannable zoomable className="g-minimap" nodeColor={(n) => (n.type === 'lane' ? 'transparent' : '#4f6df5')} />
        <Panel position="top-right" className="graph-toolbar">
          <button className="btn btn-sm" onClick={() => void setViewport({ x: 16, y: 16, zoom: 0.85 }, { duration: 300 })}>
            回到开头
          </button>
          <button className="btn btn-sm" onClick={fitHeight}>
            适应高度
          </button>
          <button className="btn btn-sm" onClick={() => void fitView({ padding: 0.05, duration: 300 })}>
            全览
          </button>
        </Panel>
        <Panel position="bottom-left" className="flow-hint">
          滚轮/触控板横向平移 · 左右拖动排序 · 上下拖到其他泳道改支线 · 从卡片右侧拖到另一卡片建立关联 · 双击连线编辑
        </Panel>
      </ReactFlow>

      {pendingLink && (
        <LinkModal
          title="建立事件关联"
          description={`${project.events.find((e) => e.id === pendingLink.source)?.title} → ${project.events.find((e) => e.id === pendingLink.target)?.title}`}
          presets={EVENT_LINK_PRESETS}
          onSubmit={(type) => {
            writeLink(pendingLink.source, pendingLink.target, type || '关联');
            setPendingLink(null);
          }}
          onClose={() => setPendingLink(null)}
        />
      )}
      {editingEdge && (
        <LinkModal
          title="编辑事件关联"
          presets={EVENT_LINK_PRESETS}
          initialType={editingEdge.type}
          onSubmit={(type) => {
            patchLink(editingEdge.source, editingEdge.linkId, type || '关联');
            setEditingEdge(null);
          }}
          onDelete={() => {
            patchLink(editingEdge.source, editingEdge.linkId, null);
            setEditingEdge(null);
          }}
          onClose={() => setEditingEdge(null)}
        />
      )}
    </div>
  );
}

export function TimelineAxis(props: { onOpen: (id: string) => void }) {
  return (
    <ReactFlowProvider>
      <AxisInner {...props} />
    </ReactFlowProvider>
  );
}
