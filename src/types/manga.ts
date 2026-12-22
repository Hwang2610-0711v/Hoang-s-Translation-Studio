export type ProviderId = 'google' | 'openai' | 'openrouter' | 'openai-compatible';

export type RedrawModelId =
  | 'gemini-nano-banana-2.1'
  | 'gemini-nano-banana-3'
  | 'gemini-3.1-flash-lite-image';

export type BubbleKind =
  | 'speech'
  | 'thought'
  | 'narration'
  | 'sfx'
  | 'whisper'
  | 'shout';

export type BackgroundType =
  | 'solid_white'
  | 'solid_black'
  | 'solid_color'
  | 'complex_art';

export type CleanMode =
  | 'smart'
  | 'ellipse'
  | 'rect'
  | 'blur_inpaint'
  | 'ai_redraw'
  | 'none';

export type ViewMode = 'translated' | 'clean' | 'original' | 'compare';

export type EditorTool = 'select' | 'draw_box' | 'brush_clean' | 'brush_restore';

export type StylePresetId =
  | 'modern_vn'
  | 'shonen_action'
  | 'wuxia_manhua'
  | 'romance_manhwa'
  | 'custom';

export interface BoxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface BubbleStyle {
  fontFamily: string;
  fontSize: number;
  autoFontSize: boolean;
  minFontSize: number;
  maxFontSize: number;
  color: string;
  strokeColor: string;
  strokeWidth: number;
  bgPillColor: string;
  bgPillOpacity: number;
  align: 'center' | 'left' | 'right';
  lineHeight: number;
  bold: boolean;
  italic: boolean;
  uppercase: boolean;
  rotation: number;
  padding: number;
}

export interface RedrawPatch {
  dataUrl: string;
  cropBox: BoxRect;
  featherPx: number;
  model: string;
}

export interface TextBubble {
  id: string;
  order: number;
  box: BoxRect;
  kind: BubbleKind;
  backgroundType: BackgroundType;
  cleanMode: CleanMode;
  cleanColor?: string;
  originalText: string;
  translatedText: string;
  speaker?: string;
  style: BubbleStyle;
  redrawPatch?: RedrawPatch;
  redrawLoading?: boolean;
  hidden?: boolean;
}

export interface BrushStroke {
  id: string;
  tool: 'clean' | 'restore';
  color: string;
  size: number;
  points: Array<{ x: number; y: number }>;
}

export interface PageSnapshot {
  bubbles: TextBubble[];
  brushStrokes: BrushStroke[];
}

export interface MangaPage {
  id: string;
  name: string;
  imageUrl: string;
  width: number;
  height: number;
  status: 'idle' | 'analyzing' | 'cleaned' | 'translated' | 'error';
  error?: string;
  bubbles: TextBubble[];
  brushStrokes: BrushStroke[];
  summary?: string;
  history: PageSnapshot[];
  future: PageSnapshot[];
}

export interface GlossaryEntry {
  id: string;
  sourceTerm: string;
  targetTerm: string;
  pronounRule: string;
  note: string;
  locked?: boolean;
}

export interface PageSummaryItem {
  pageId: string;
  pageName: string;
  summary: string;
}

export interface ChapterMemory {
  glossary: GlossaryEntry[];
  stylePreset: StylePresetId;
  customInstructions: string;
  pageSummaries: PageSummaryItem[];
}

export interface ApiSettings {
  provider: ProviderId;
  apiKey: string;
  baseUrl: string;
  model: string;
  useProxy: boolean;
  redrawModel: RedrawModelId;
  redrawApiKey: string;
  sourceLang: string;
  targetLang: string;
  readingDirection: 'rtl' | 'ltr';
  detectOutsideText: boolean;
  autoRedrawComplex: boolean;
  saveKeyInSessionOnly: boolean;
  defaultFont: string;
}

export const MANGA_FONTS = [
  { id: 'Be Vietnam Pro', label: 'Be Vietnam Pro (Sắc nét, chuẩn Việt)' },
  { id: 'Roboto', label: 'Roboto (Hiện đại, dễ đọc)' },
  { id: 'Patrick Hand', label: 'Patrick Hand (Viết tay tự nhiên)' },
  { id: 'Nunito', label: 'Nunito (Bo tròn, dễ thương)' },
  { id: 'Mali', label: 'Mali (Truyện tranh, vui nhộn)' },
  { id: 'Comicka', label: 'Comicka (Comic cổ điển)' },
  { id: 'Komika Hand', label: 'Komika Hand (Nét truyện tranh)' },
  { id: 'Cookies', label: 'Cookies (SFX / Tiêu đề)' },
] as const;

export const GEMINI_VISION_MODELS = [
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (Khuyên dùng — Nhanh & chuẩn)' },
  { id: 'gemini-4-neon', label: 'Gemini 4 Neon (Dịch cực mượt, thông minh nhất)' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (Siêu nhanh, siêu rẻ)' },
  { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash-Lite (Nhẹ, tiết kiệm)' },
] as const;

export const REDRAW_MODELS: Array<{ id: RedrawModelId; label: string; desc: string }> = [
  {
    id: 'gemini-nano-banana-2.1',
    label: 'Nano Banana 2.1 (Khuyên dùng)',
    desc: 'Nhanh, chi phí thấp, xóa chữ & tái tạo nền mượt.',
  },
  {
    id: 'gemini-nano-banana-3',
    label: 'Nano Banana 3 (Hard Mask v1beta)',
    desc: 'Chất lượng cao nhất, sửa đúng pixel trong mask (Paid tier).',
  },
  {
    id: 'gemini-3.1-flash-lite-image',
    label: 'Nano Banana 2 Lite',
    desc: 'Siêu nhanh & rẻ nhất cho vùng nền đơn giản.',
  },
];

export const SOURCE_LANGS = [
  'Japanese',
  'Korean',
  'Chinese (Simplified)',
  'Chinese (Traditional)',
  'English',
  'Auto',
] as const;

export const TARGET_LANGS = [
  'Vietnamese',
  'English',
  'Japanese',
  'Korean',
  'Chinese (Simplified)',
] as const;

export const STYLE_PRESETS: Record<
  StylePresetId,
  { label: string; prompt: string }
> = {
  modern_vn: {
    label: 'Hiện đại / Đời thường',
    prompt:
      'Dịch tự nhiên như lời thoại người Việt hiện đại, câu ngắn gọn vừa bóng thoại, ưu tiên đại từ đúng quan hệ nhân vật (tao/mày, cậu/tớ, anh/em, tôi/cô...).',
  },
  shonen_action: {
    label: 'Shonen / Hành động',
    prompt:
      'Giọng văn mạnh mẽ, giàu năng lượng, quyết đoán. Tên chiêu thức/kỹ năng dịch ngầu, giữ nhất quán xuyên suốt. SFX dịch ngắn gọn, sống động.',
  },
  wuxia_manhua: {
    label: 'Cổ trang / Tiên hiệp',
    prompt:
      'Văn phong cổ trang Hán-Việt mượt mà vừa phải (ta/ngươi, huynh/đệ, tại hạ, cô nương, sư phụ...). Tránh lạm dụng từ quá khó hiểu, giữ nhịp câu gãy gọn.',
  },
  romance_manhwa: {
    label: 'Lãng mạn / Manhwa',
    prompt:
      'Giọng văn mềm mại, giàu cảm xúc, tinh tế. Chú trọng sắc thái xưng hô (anh/em, cậu/tớ, tiền bối/em...) thể hiện đúng khoảng cách tình cảm.',
  },
  custom: {
    label: 'Tùy chỉnh riêng',
    prompt: '',
  },
};

export const DEFAULT_API_SETTINGS: ApiSettings = {
  provider: 'google',
  apiKey: '',
  baseUrl: 'https://api.openai.com/v1',
  model: 'gemini-4-hydrogen',
  useProxy: false,
  redrawModel: 'gemini-nano-banana-2.1',
  redrawApiKey: '',
  sourceLang: 'Japanese',
  targetLang: 'Vietnamese',
  readingDirection: 'rtl',
  detectOutsideText: true,
  autoRedrawComplex: false,
  saveKeyInSessionOnly: true,
  defaultFont: 'Be Vietnam Pro',
};

export const DEFAULT_CHAPTER_MEMORY: ChapterMemory = {
  glossary: [],
  stylePreset: 'modern_vn',
  customInstructions: '',
  pageSummaries: [],
};

export function createDefaultBubbleStyle(
  kind: BubbleKind,
  bgType: BackgroundType,
  defaultFont = 'Be Vietnam Pro'
): BubbleStyle {
  const isDarkBg = bgType === 'solid_black';
  const isSfx = kind === 'sfx';
  const isShout = kind === 'shout';
  const isNarration = kind === 'narration';

  return {
    fontFamily: isSfx ? 'Cookies' : defaultFont,
    fontSize: isSfx ? 28 : 20,
    autoFontSize: true,
    minFontSize: 10,
    maxFontSize: isSfx ? 68 : isShout ? 42 : 34,
    color: isDarkBg ? '#f8fafc' : isSfx ? '#ffffff' : '#111827',
    strokeColor: isDarkBg ? '#000000' : isSfx ? '#0f172a' : '#ffffff',
    strokeWidth: isSfx ? 4 : bgType === 'complex_art' ? 3 : 0,
    bgPillColor: isDarkBg ? '#0f172a' : '#ffffff',
    bgPillOpacity: 0,
    align: isNarration ? 'left' : 'center',
    lineHeight: 1.24,
    bold: isShout || isSfx,
    italic: kind === 'thought' || kind === 'whisper',
    uppercase: isShout,
    rotation: 0,
    padding: isSfx ? 2 : 8,
  };
}
