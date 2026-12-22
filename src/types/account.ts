import type { BrushStroke, ChapterMemory, MangaPage, TextBubble } from './manga';

export const MAX_TASKS_PER_USER = 3;
export const MAX_PAGES_PER_TASK = 200;

export interface AuthUser {
  id: string;
  username: string;
  createdAt: string;
}

export interface SavedTaskSummary {
  id: string;
  title: string;
  coverUrl: string | null;
  pageCount: number;
  translatedCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface SerializedPage {
  id: string;
  name: string;
  imageUrl: string;
  width: number;
  height: number;
  status: MangaPage['status'];
  error?: string;
  bubbles: TextBubble[];
  brushStrokes: BrushStroke[];
  summary?: string;
}

export interface SavedTaskDetail extends SavedTaskSummary {
  pages: SerializedPage[];
  memory: ChapterMemory | null;
}

export interface TranslationHistoryItem {
  id: string;
  taskId: string | null;
  title: string;
  pageCount: number;
  translatedCount: number;
  status: 'active' | 'deleted';
  createdAt: string;
  lastTranslatedAt: string;
}

export interface DashboardStats {
  totalTasksTranslated: number;
  totalPagesTranslated: number;
  activeTaskCount: number;
  maxTasks: number;
  maxPagesPerTask: number;
}

export interface DashboardData {
  tasks: SavedTaskSummary[];
  history: TranslationHistoryItem[];
  stats: DashboardStats;
}
