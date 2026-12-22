import { GoogleGenAI } from '@google/genai';
import {
  STYLE_PRESETS,
  createDefaultBubbleStyle,
  type ApiSettings,
  type BackgroundType,
  type BoxRect,
  type BubbleKind,
  type ChapterMemory,
  type CleanMode,
  type TextBubble,
} from '../types/manga';
import { createId, descaleBox2d } from '../utils/geometry';
import { formatGlossaryForPrompt, type IncomingGlossaryUpdate } from '../utils/glossary';

export interface AnalyzedPageResult {
  bubbles: TextBubble[];
  glossaryUpdates: IncomingGlossaryUpdate[];
  pageSummary: string;
}

export interface SingleCropResult {
  originalText: string;
  translatedText: string;
  kind?: BubbleKind;
  backgroundType?: BackgroundType;
}

const VALID_KINDS = new Set<BubbleKind>([
  'speech',
  'thought',
  'narration',
  'sfx',
  'whisper',
  'shout',
]);

const VALID_BG_TYPES = new Set<BackgroundType>([
  'solid_white',
  'solid_black',
  'solid_color',
  'complex_art',
]);

const PAGE_ANALYSIS_SCHEMA = {
  type: 'object',
  properties: {
    bubbles: {
      type: 'array',
      description: 'Ordered list of text bubbles and sound effects detected on the manga page.',
      items: {
        type: 'object',
        properties: {
          box_2d: {
            type: 'array',
            items: { type: 'integer' },
            description: 'Tight bounding box [ymin, xmin, ymax, xmax] normalized to 0-1000 around the text region inside the bubble.',
          },
          kind: {
            type: 'string',
            enum: ['speech', 'thought', 'narration', 'sfx', 'whisper', 'shout'],
          },
          background_type: {
            type: 'string',
            enum: ['solid_white', 'solid_black', 'solid_color', 'complex_art'],
            description: 'Use solid_white for white bubbles, solid_black for black bubbles, solid_color for flat colored boxes, complex_art for text directly over artwork/screentones/gradients/SFX.',
          },
          speaker: {
            type: 'string',
            description: 'Short speaker name/hint if identifiable from context, otherwise empty string.',
          },
          original_text: {
            type: 'string',
            description: 'Transcribed source text (ignore tiny furigana/ruby).',
          },
          translated_text: {
            type: 'string',
            description: 'Natural translation in target language. Use **bold** or *italic* sparingly for emphasis.',
          },
        },
        required: ['box_2d', 'kind', 'background_type', 'original_text', 'translated_text'],
      },
    },
    glossary_updates: {
      type: 'array',
      description: 'Only truly new recurring character names, special terms, or pronoun relationship rules discovered on this page.',
      items: {
        type: 'object',
        properties: {
          source_term: { type: 'string' },
          target_term: { type: 'string' },
          pronoun_rule: { type: 'string' },
          note: { type: 'string' },
        },
        required: ['source_term', 'target_term'],
      },
    },
    page_summary: {
      type: 'string',
      description: '1-2 concise sentences summarizing events & speaker tone on this page for chapter memory.',
    },
  },
  required: ['bubbles', 'glossary_updates', 'page_summary'],
};

const SINGLE_CROP_SCHEMA = {
  type: 'object',
  properties: {
    original_text: { type: 'string' },
    translated_text: { type: 'string' },
    kind: {
      type: 'string',
      enum: ['speech', 'thought', 'narration', 'sfx', 'whisper', 'shout'],
    },
    background_type: {
      type: 'string',
      enum: ['solid_white', 'solid_black', 'solid_color', 'complex_art'],
    },
  },
  required: ['original_text', 'translated_text'],
};

export function formatFriendlyAiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (lower.includes('401') || lower.includes('api key') || lower.includes('unauthenticated') || lower.includes('invalid_api_key')) {
    return `API key không hợp lệ hoặc bị thiếu quyền truy cập. (${raw})`;
  }
  if (lower.includes('403') || lower.includes('permission') || lower.includes('billing') || lower.includes('paid')) {
    return `Model này yêu cầu API key bật thanh toán (Paid Tier) hoặc bị từ chối quyền. (${raw})`;
  }
  if (lower.includes('429') || lower.includes('quota') || lower.includes('rate limit')) {
    return `Vượt giới hạn tốc độ / quota API (429). Vui lòng chờ vài giây hoặc đổi sang model Lite. (${raw})`;
  }
  if (lower.includes('failed to fetch') || lower.includes('cors') || lower.includes('networkerror')) {
    return `Lỗi kết nối mạng hoặc CORS bị chặn từ trình duyệt. Nếu dùng OpenAI-Compatible, hãy bật tùy chọn "Dùng Proxy /api/proxy" trong Cài đặt AI. (${raw})`;
  }
  if (lower.includes('404') || lower.includes('not found')) {
    return `Không tìm thấy model hoặc endpoint. Kiểm tra lại tên model và Base URL. (${raw})`;
  }
  return raw;
}

function stripJsonFences(text: string): string {
  let clean = text.trim();
  if (clean.startsWith('```')) {
    clean = clean.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  }
  const firstBrace = clean.indexOf('{');
  const lastBrace = clean.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return clean.slice(firstBrace, lastBrace + 1);
  }
  return clean;
}

function parseJsonLoose<T>(text: string): T {
  const cleaned = stripJsonFences(text);
  return JSON.parse(cleaned) as T;
}

export function normalizeBaseUrl(baseUrl: string): string {
  let url = baseUrl.trim().replace(/\/+$/, '');
  for (const suffix of ['/chat/completions', '/models']) {
    if (url.toLowerCase().endsWith(suffix)) {
      url = url.slice(0, -suffix.length).replace(/\/+$/, '');
    }
  }
  return url;
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Không thể tải ảnh để xử lý.'));
    img.src = src;
  });
}

export function prepareImageForVision(
  img: HTMLImageElement,
  maxSide = 1800,
  quality = 0.9
): { base64: string; mimeType: 'image/jpeg' } {
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale));
  const h = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Trình duyệt không hỗ trợ Canvas 2D.');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  const dataUrl = canvas.toDataURL('image/jpeg', quality);
  return {
    base64: dataUrl.replace(/^data:image\/\w+;base64,/, ''),
    mimeType: 'image/jpeg',
  };
}

function cropBoxToBase64Jpeg(
  img: HTMLImageElement,
  box: BoxRect,
  padPx = 12
): { base64: string; mimeType: 'image/jpeg' } {
  const sx = Math.max(0, box.x - padPx);
  const sy = Math.max(0, box.y - padPx);
  const ex = Math.min(img.naturalWidth, box.x + box.w + padPx);
  const ey = Math.min(img.naturalHeight, box.y + box.h + padPx);
  const sw = Math.max(1, ex - sx);
  const sh = Math.max(1, ey - sy);

  const scale = Math.min(2, 1024 / Math.max(sw, sh));
  const dw = Math.max(1, Math.round(sw * Math.max(1, scale)));
  const dh = Math.max(1, Math.round(sh * Math.max(1, scale)));

  const canvas = document.createElement('canvas');
  canvas.width = dw;
  canvas.height = dh;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Trình duyệt không hỗ trợ Canvas 2D.');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, dw, dh);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);

  const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
  return {
    base64: dataUrl.replace(/^data:image\/\w+;base64,/, ''),
    mimeType: 'image/jpeg',
  };
}

function buildSystemInstruction(settings: ApiSettings, memory: ChapterMemory): string {
  const preset = STYLE_PRESETS[memory.stylePreset];
  const styleBlock = [preset?.prompt, memory.customInstructions.trim()]
    .filter(Boolean)
    .join('\n');

  const readingOrder =
    settings.readingDirection === 'rtl'
      ? 'phải sang trái, trên xuống dưới (chuẩn Manga Nhật)'
      : 'trái sang phải, trên xuống dưới (chuẩn Manhwa/Manhua/Comic)';

  const outsideRule = settings.detectOutsideText
    ? '- Quét cả chữ ngoài bóng thoại (narration, caption, SFX/âm thanh nền). Đánh dấu kind = "sfx" hoặc "narration" và background_type = "complex_art" nếu chữ đè trực tiếp lên nét vẽ/screentone.'
    : '- CHỈ quét chữ nằm BÊN TRONG bóng thoại hoặc hộp dẫn truyện rõ ràng. Bỏ qua SFX âm thanh vẽ tay đè lên nền tranh.';

  return [
    `Bạn là chuyên gia biên tập, OCR, phân tích bố cục và dịch truyện tranh (${settings.sourceLang} → ${settings.targetLang}).`,
    `Thứ tự đọc các khung thoại: ${readingOrder}.`,
    '',
    'QUY TẮC PHÁT HIỆN KHUNG (box_2d):',
    '- Trả về `box_2d` theo đúng định dạng `[ymin, xmin, ymax, xmax]` chuẩn hóa từ `0` đến `1000`.',
    '- Khoanh gọn toàn bộ khối chữ bên trong từng bóng thoại (KHÔNG lấy lẹm ra ngoài viền đen của bóng thoại, nhưng đủ rộng để chứa toàn bộ dòng chữ).',
    '- Không bỏ sót bóng thoại nhỏ, nhưng bỏ qua số trang, watermark góc trang và furigana/ruby siêu nhỏ.',
    outsideRule,
    '- Phân loại `background_type` chính xác: `solid_white` (bóng thoại nền trắng), `solid_black` (bóng thoại nền đen), `solid_color` (nền màu trơn), `complex_art` (chữ đè trực tiếp lên tranh vẽ, gradient, screentone đậm hoặc nền rối).',
    '',
    'QUY TẮC DỊCH & MẠCH CHƯƠNG:',
    `- Ngôn ngữ đích: ${settings.targetLang}. Dịch cô đọng, tự nhiên, đúng cảm xúc để đặt vừa khít bóng thoại.`,
    '- Giữ nhất quán tuyệt đối tên nhân vật, thuật ngữ và cách xưng hô với TỪ ĐIỂN CHƯƠNG (Glossary) bên dưới.',
    '- Có thể dùng `**in đậm**` hoặc `*in nghiêng*` khi bản gốc nhấn mạnh cảm xúc.',
    '- Trong `glossary_updates`, CHỈ thêm tên nhân vật/thuật ngữ/cặp xưng hô MỚI thực sự xuất hiện trên trang này.',
    styleBlock ? `\nPHONG CÁCH DỊCH:\n${styleBlock}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function buildUserPrompt(memory: ChapterMemory, pageName: string): string {
  const recentSummaries = memory.pageSummaries.slice(-4);
  const summaryBlock = recentSummaries.length
    ? recentSummaries.map((s) => `- ${s.pageName}: ${s.summary}`).join('\n')
    : 'Đây là trang đầu hoặc chưa có tóm tắt trước đó.';

  return [
    `Trang hiện tại: ${pageName}`,
    '',
    'TỪ ĐIỂN & QUY TẮC XƯNG HÔ HIỆN TẠI (Glossary):',
    formatGlossaryForPrompt(memory.glossary),
    '',
    'BỐI CẢNH CÁC TRANG TRƯỚC:',
    summaryBlock,
    '',
    'Hãy trả về JSON đúng schema gồm `bubbles`, `glossary_updates` và `page_summary`.',
  ].join('\n');
}

function getEffectiveEndpoint(targetUrl: string, useProxy: boolean): { url: string; headers: Record<string, string> } {
  if (!useProxy) {
    return { url: targetUrl, headers: {} };
  }
  return {
    url: '/api/proxy',
    headers: { 'x-target-url': targetUrl },
  };
}

function getDefaultOpenAiBase(provider: ApiSettings['provider'], configuredBase: string): string {
  if (provider === 'openai') return 'https://api.openai.com/v1';
  if (provider === 'openrouter') return 'https://openrouter.ai/api/v1';
  return normalizeBaseUrl(configuredBase || 'https://api.openai.com/v1');
}

async function callOpenAiCompatibleJson(
  settings: ApiSettings,
  systemPrompt: string,
  userText: string,
  base64: string,
  mimeType: string,
  schemaJson: Record<string, unknown>
): Promise<string> {
  const baseUrl = getDefaultOpenAiBase(settings.provider, settings.baseUrl);
  const targetUrl = `${baseUrl}/chat/completions`;
  const { url, headers: proxyHeaders } = getEffectiveEndpoint(targetUrl, settings.useProxy);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...proxyHeaders,
  };
  if (settings.apiKey.trim()) {
    headers['Authorization'] = `Bearer ${settings.apiKey.trim()}`;
  }
  if (settings.provider === 'openrouter') {
    headers['HTTP-Referer'] = window.location.origin;
    headers['X-Title'] = 'Manga Studio Web';
  }

  const schemaInstruction = `${userText}\n\nChỉ trả về duy nhất 1 đối tượng JSON hợp lệ khớp schema sau (không kèm giải thích):\n${JSON.stringify(schemaJson)}`;

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: settings.model.trim() || 'gpt-4.1-mini',
      temperature: 0.2,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        {
          role: 'user',
          content: [
            { type: 'text', text: schemaInstruction },
            {
              type: 'image_url',
              image_url: { url: `data:${mimeType};base64,${base64}` },
            },
          ],
        },
      ],
    }),
  });

  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status}: ${bodyText.slice(0, 300)}`);
  }

  const data = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data?.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('Model không trả về nội dung JSON.');
  }
  return content;
}

export async function analyzeAndTranslatePage(
  img: HTMLImageElement,
  pageName: string,
  settings: ApiSettings,
  memory: ChapterMemory
): Promise<AnalyzedPageResult> {
  if (!settings.apiKey.trim() && settings.provider !== 'openai-compatible') {
    throw new Error('Vui lòng nhập API key trong tab "Cài đặt AI" trước khi dịch.');
  }

  const { base64, mimeType } = prepareImageForVision(img, 1800, 0.9);
  const systemPrompt = buildSystemInstruction(settings, memory);
  const userPrompt = buildUserPrompt(memory, pageName);

  let rawText: string | null | undefined = null;

  try {
    if (settings.provider === 'google') {
      const client = new GoogleGenAI({ apiKey: settings.apiKey.trim() });
      const interaction = await client.interactions.create({
        model: settings.model.trim() || 'gemini-4-hydrogen',
        store: false,
        system_instruction: systemPrompt,
        input: [
          { type: 'text', text: userPrompt },
          { type: 'image', data: base64, mime_type: mimeType },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: PAGE_ANALYSIS_SCHEMA,
        },
      });
      rawText = interaction.output_text;
    } else {
      rawText = await callOpenAiCompatibleJson(
        settings,
        systemPrompt,
        userPrompt,
        base64,
        mimeType,
        PAGE_ANALYSIS_SCHEMA
      );
    }
  } catch (err) {
    throw new Error(formatFriendlyAiError(err));
  }

  if (!rawText) {
    throw new Error('AI không trả về dữ liệu văn bản nào cho trang này.');
  }

  let parsed: {
    bubbles?: Array<{
      box_2d?: unknown;
      kind?: string;
      background_type?: string;
      speaker?: string;
      original_text?: string;
      translated_text?: string;
    }>;
    glossary_updates?: IncomingGlossaryUpdate[];
    page_summary?: string;
  };

  try {
    parsed = parseJsonLoose(rawText);
  } catch {
    throw new Error('Không thể đọc dữ liệu JSON từ phản hồi AI. Hãy thử lại hoặc chọn model thông minh hơn (vd: gemini-4-hydrogen).');
  }

  const bubbles: TextBubble[] = [];
  const rawBubbles = Array.isArray(parsed.bubbles) ? parsed.bubbles : [];

  rawBubbles.forEach((raw) => {
    const box = descaleBox2d(raw.box_2d, img.naturalWidth, img.naturalHeight, 14);
    if (!box) return;

    const kind: BubbleKind = VALID_KINDS.has(raw.kind as BubbleKind)
      ? (raw.kind as BubbleKind)
      : 'speech';
    const bgType: BackgroundType = VALID_BG_TYPES.has(raw.background_type as BackgroundType)
      ? (raw.background_type as BackgroundType)
      : 'solid_white';

    const cleanMode: CleanMode =
      bgType === 'complex_art' ? 'blur_inpaint' : 'smart';

    bubbles.push({
      id: createId('b'),
      order: bubbles.length + 1,
      box,
      kind,
      backgroundType: bgType,
      cleanMode,
      originalText: String(raw.original_text ?? '').trim(),
      translatedText: String(raw.translated_text ?? '').trim(),
      speaker: raw.speaker ? String(raw.speaker).trim() : undefined,
      style: createDefaultBubbleStyle(kind, bgType, settings.defaultFont),
    });
  });

  return {
    bubbles,
    glossaryUpdates: Array.isArray(parsed.glossary_updates) ? parsed.glossary_updates : [],
    pageSummary: typeof parsed.page_summary === 'string' ? parsed.page_summary.trim() : '',
  };
}

export async function analyzeSingleCrop(
  img: HTMLImageElement,
  box: BoxRect,
  settings: ApiSettings,
  memory: ChapterMemory
): Promise<SingleCropResult> {
  if (!settings.apiKey.trim() && settings.provider !== 'openai-compatible') {
    throw new Error('Vui lòng nhập API key trong tab "Cài đặt AI".');
  }

  const { base64, mimeType } = cropBoxToBase64Jpeg(img, box, 12);
  const preset = STYLE_PRESETS[memory.stylePreset];
  const systemPrompt = [
    `Bạn là chuyên gia OCR & dịch 1 khung thoại truyện tranh (${settings.sourceLang} → ${settings.targetLang}).`,
    preset?.prompt || '',
    memory.customInstructions.trim(),
    'Bỏ qua furigana/ruby nhỏ. Giữ nhất quán với Glossary bên dưới.',
  ]
    .filter(Boolean)
    .join('\n');

  const userPrompt = [
    'TỪ ĐIỂN & QUY TẮC XƯNG HÔ:',
    formatGlossaryForPrompt(memory.glossary),
    '',
    'Hãy OCR nguyên văn (`original_text`) và dịch tự nhiên (`translated_text`) cho khung ảnh cắt này.',
  ].join('\n');

  let rawText: string | null | undefined = null;

  try {
    if (settings.provider === 'google') {
      const client = new GoogleGenAI({ apiKey: settings.apiKey.trim() });
      const interaction = await client.interactions.create({
        model: settings.model.trim() || 'gemini-4-hydrogen',
        store: false,
        system_instruction: systemPrompt,
        input: [
          { type: 'text', text: userPrompt },
          { type: 'image', data: base64, mime_type: mimeType },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: SINGLE_CROP_SCHEMA,
        },
      });
      rawText = interaction.output_text;
    } else {
      rawText = await callOpenAiCompatibleJson(
        settings,
        systemPrompt,
        userPrompt,
        base64,
        mimeType,
        SINGLE_CROP_SCHEMA
      );
    }
  } catch (err) {
    throw new Error(formatFriendlyAiError(err));
  }

  if (!rawText) {
    throw new Error('AI không trả về kết quả cho khung này.');
  }

  const parsed = parseJsonLoose<{
    original_text?: string;
    translated_text?: string;
    kind?: string;
    background_type?: string;
  }>(rawText);

  return {
    originalText: String(parsed.original_text ?? '').trim(),
    translatedText: String(parsed.translated_text ?? '').trim(),
    kind: VALID_KINDS.has(parsed.kind as BubbleKind) ? (parsed.kind as BubbleKind) : undefined,
    backgroundType: VALID_BG_TYPES.has(parsed.background_type as BackgroundType)
      ? (parsed.background_type as BackgroundType)
      : undefined,
  };
}

export async function fetchAvailableModels(
  baseUrl: string,
  apiKey: string,
  useProxy: boolean
): Promise<string[]> {
  const normalized = normalizeBaseUrl(baseUrl);
  if (!normalized) throw new Error('Vui lòng nhập Base URL trước.');

  const targetUrl = `${normalized}/models`;
  const { url, headers: proxyHeaders } = getEffectiveEndpoint(targetUrl, useProxy);

  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...proxyHeaders,
  };
  if (apiKey.trim()) {
    headers['Authorization'] = `Bearer ${apiKey.trim()}`;
  }

  const res = await fetch(url, { method: 'GET', headers });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
  }

  const json = (await res.json()) as { data?: Array<{ id?: string }> } | Array<{ id?: string }>;
  const list = Array.isArray(json) ? json : Array.isArray(json.data) ? json.data : [];
  return list
    .map((item) => item?.id)
    .filter((id): id is string => typeof id === 'string' && id.length > 0)
    .sort((a, b) => a.localeCompare(b));
}
