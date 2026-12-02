export type ID = string;

export interface CharacterRelation {
  targetId: ID;
  type: string;
  note: string;
}

export type AppearanceStatus = 'appeared' | 'mentioned' | 'unseen';

export interface Character {
  id: ID;
  name: string;
  aliases: string[];
  age: string;
  gender: string;
  appearance: string;
  personality: string;
  background: string;
  avatar?: string;
  factionIds: ID[];
  relations: CharacterRelation[];
  tags: string[];
  notes: string;
  /** 口头禅 / 心声 */
  catchphrase: string;
  /** 首次出场的章节（关联大纲） */
  firstChapterId: ID | null;
  appearanceStatus: AppearanceStatus;
}

export interface WorldCategory {
  id: ID;
  name: string;
  builtin?: boolean;
}

export interface WorldEntry {
  id: ID;
  categoryId: ID;
  name: string;
  summary: string;
  content: string;
  tags: string[];
}

export interface FactionRelation {
  targetId: ID;
  type: string;
}

export interface Faction {
  id: ID;
  name: string;
  type: string;
  description: string;
  leaderId: ID | null;
  memberIds: ID[];
  goals: string;
  relations: FactionRelation[];
}

export type Importance = 'low' | 'normal' | 'high';
export type EventKind = 'reality' | 'memory' | 'dream';

/** 事件之间的有向关联（因果 / 伏笔 / 呼应…） */
export interface EventLink {
  id: ID;
  targetId: ID;
  type: string;
}

export interface TimelineEvent {
  id: ID;
  title: string;
  time: string;
  description: string;
  characterIds: ID[];
  locationIds: ID[];
  importance: Importance;
  kind: EventKind;
  /** 支线 / 泳道，如 A线、B线、W0；空字符串表示主线 */
  track: string;
  links: EventLink[];
}

/** 任意两个实体（人物 / 势力 / 词条 / 事件）之间的通用关联 */
export interface GraphLink {
  id: ID;
  sourceId: ID;
  targetId: ID;
  type: string;
  note: string;
}

export interface NodePosition {
  x: number;
  y: number;
}

export interface Volume {
  id: ID;
  title: string;
}

export type ChapterStatus = 'planned' | 'drafting' | 'revising' | 'done';

export interface Foreshadow {
  id: ID;
  text: string;
  resolved: boolean;
}

export interface Chapter {
  id: ID;
  volumeId: ID;
  title: string;
  synopsis: string;
  characterIds: ID[];
  status: ChapterStatus;
  wordCount: number;
  /** 伏笔 / 待回收 */
  foreshadows: Foreshadow[];
}

export interface Project {
  id: ID;
  name: string;
  genre: string;
  summary: string;
  createdAt: number;
  updatedAt: number;
  characters: Character[];
  worldCategories: WorldCategory[];
  worldEntries: WorldEntry[];
  factions: Faction[];
  events: TimelineEvent[];
  volumes: Volume[];
  chapters: Chapter[];
  links: GraphLink[];
  /** 关系图谱中各节点的位置（键为实体 ID） */
  graphPositions: Record<ID, NodePosition>;
}

export const CHAPTER_STATUS_LABEL: Record<ChapterStatus, string> = {
  planned: '计划中',
  drafting: '写作中',
  revising: '修改中',
  done: '已完成',
};

export const IMPORTANCE_LABEL: Record<Importance, string> = {
  low: '次要',
  normal: '普通',
  high: '关键',
};

export const APPEARANCE_STATUS_LABEL: Record<AppearanceStatus, string> = {
  appeared: '已出场',
  mentioned: '仅提及',
  unseen: '未出场',
};

export const EVENT_KIND_LABEL: Record<EventKind, string> = {
  reality: '现实',
  memory: '回忆',
  dream: '梦境',
};

export const EXPORT_FORMAT = 'novel-setting-manager';
export const EXPORT_VERSION = 1;

export interface ExportFile {
  format: typeof EXPORT_FORMAT;
  version: number;
  exportedAt: string;
  projects: Project[];
}
