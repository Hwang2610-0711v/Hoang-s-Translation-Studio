import { GoogleGenAI } from '@google/genai';
import type { ApiSettings, BoxRect, RedrawPatch } from '../types/manga';
import { computeCropBoxWithPadding } from '../utils/geometry';
import { formatFriendlyAiError } from './aiProvider';

const MAX_INFERENCE_SIDE = 1024;

function extractCropPngAndMask(
  img: HTMLImageElement,
  cropBox: BoxRect,
  targetBox: BoxRect
): {
  cropPngBase64: string;
  maskPngBase64: string;
  width: number;
  height: number;
} {
  const scale = Math.min(1, MAX_INFERENCE_SIDE / Math.max(cropBox.w, cropBox.h));
  const dw = Math.max(64, Math.round(cropBox.w * scale));
  const dh = Math.max(64, Math.round(cropBox.h * scale));

  // Crop base image
  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = dw;
  cropCanvas.height = dh;
  const cropCtx = cropCanvas.getContext('2d');
  if (!cropCtx) throw new Error('Không thể khởi tạo Canvas 2D cho Redraw.');

  cropCtx.drawImage(
    img,
    cropBox.x,
    cropBox.y,
    cropBox.w,
    cropBox.h,
    0,
    0,
    dw,
    dh
  );
  const cropPngBase64 = cropCanvas
    .toDataURL('image/png')
    .replace(/^data:image\/png;base64,/, '');

  // Build exact matching-dimension binary mask (white = edit, black = preserve)
  const maskCanvas = document.createElement('canvas');
  maskCanvas.width = dw;
  maskCanvas.height = dh;
  const maskCtx = maskCanvas.getContext('2d');
  if (!maskCtx) throw new Error('Không thể khởi tạo Mask Canvas cho Redraw.');

  maskCtx.fillStyle = '#000000';
  maskCtx.fillRect(0, 0, dw, dh);

  const expandX = Math.max(4, Math.round(targetBox.w * 0.04));
  const expandY = Math.max(4, Math.round(targetBox.h * 0.04));

  const mx = (targetBox.x - expandX - cropBox.x) * (dw / cropBox.w);
  const my = (targetBox.y - expandY - cropBox.y) * (dh / cropBox.h);
  const mw = (targetBox.w + expandX * 2) * (dw / cropBox.w);
  const mh = (targetBox.h + expandY * 2) * (dh / cropBox.h);

  maskCtx.fillStyle = '#ffffff';
  maskCtx.beginPath();
  maskCtx.roundRect(mx, my, mw, mh, Math.min(mw, mh) * 0.14);
  maskCtx.fill();

  const maskPngBase64 = maskCanvas
    .toDataURL('image/png')
    .replace(/^data:image\/png;base64,/, '');

  return { cropPngBase64, maskPngBase64, width: dw, height: dh };
}

function extractImageFromInteraction(interaction: {
  output_image?: { data?: string; mime_type?: string } | null;
  steps?: Array<{
    type?: string;
    content?: Array<{ type?: string; data?: string; mime_type?: string }>;
  }>;
}): { data: string; mimeType: string } | null {
  if (interaction.output_image?.data) {
    return {
      data: interaction.output_image.data,
      mimeType: interaction.output_image.mime_type || 'image/png',
    };
  }
  for (const step of interaction.steps ?? []) {
    if (step.type !== 'model_output') continue;
    for (const item of step.content ?? []) {
      if (item.type === 'image' && item.data) {
        return {
          data: item.data,
          mimeType: item.mime_type || 'image/png',
        };
      }
    }
  }
  return null;
}

export async function redrawBubbleRegion(
  img: HTMLImageElement,
  targetBox: BoxRect,
  settings: ApiSettings
): Promise<RedrawPatch> {
  const apiKey = (
    settings.redrawApiKey.trim() ||
    (settings.provider === 'google' ? settings.apiKey.trim() : '')
  );

  if (!apiKey) {
    throw new Error(
      'Tính năng AI Redraw cần Gemini API key (điền trong mục "API Key chính" nếu chọn Google, hoặc ô "Gemini Key riêng cho Redraw").'
    );
  }

  const model = settings.redrawModel || 'gemini-nano-banana-2.1';
  const cropBox = computeCropBoxWithPadding(
    targetBox,
    img.naturalWidth,
    img.naturalHeight,
    0.5,
    28,
    120,
    192
  );

  const { cropPngBase64, maskPngBase64 } = extractCropPngAndMask(
    img,
    cropBox,
    targetBox
  );

  const prompt =
    'Remove all text, lettering, and sound effects inside the text region and cleanly reconstruct the underlying manga artwork, screentones, hatching, gradients, and linework matching the surrounding style. Do not add any new text or alter characters outside the text area.';

  try {
    let interaction: {
      output_image?: { data?: string; mime_type?: string } | null;
      steps?: Array<{
        type?: string;
        content?: Array<{ type?: string; data?: string; mime_type?: string }>;
      }>;
    };

    if (model === 'gemini-nano-banana-3') {
      // Hard-mask native inpainting requires v1beta
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { apiVersion: 'v1beta', timeout: 300_000 },
      });

      interaction = (await ai.interactions.create({
        model,
        store: false,
        input: [
          {
            type: 'image',
            mime_type: 'image/png',
            data: cropPngBase64,
            annotations: [
              { type: 'image_metadata', reference_type: 'base_image' },
            ],
          },
          {
            type: 'image',
            mime_type: 'image/png',
            data: maskPngBase64,
            annotations: [
              { type: 'image_metadata', reference_type: 'mask' },
            ],
          },
          { type: 'text', text: prompt },
        ],
        response_modalities: ['image'],
        response_format: {
          type: 'image',
          mime_type: 'image/png',
          image_size: '1K',
        },
      })) as typeof interaction;
    } else {
      // Fast crop-and-blend editing with Nano Banana 2.1 or 2 Lite
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { timeout: 180_000 },
      });

      interaction = (await ai.interactions.create({
        model,
        store: false,
        input: [
          {
            type: 'text',
            text: `${prompt} Keep the exact same framing, aspect ratio, colors, and black ink line style.`,
          },
          {
            type: 'image',
            mime_type: 'image/png',
            data: cropPngBase64,
          },
        ],
        response_modalities: ['image'],
      })) as typeof interaction;
    }

    const imageOut = extractImageFromInteraction(interaction);
    if (!imageOut) {
      throw new Error('Model Redraw không trả về dữ liệu ảnh.');
    }

    const dataUrl = `data:${imageOut.mimeType};base64,${imageOut.data}`;
    return {
      dataUrl,
      cropBox,
      featherPx: Math.max(4, Math.min(12, Math.round(Math.min(targetBox.w, targetBox.h) * 0.08))),
      model,
    };
  } catch (err) {
    throw new Error(`AI Redraw thất bại: ${formatFriendlyAiError(err)}`);
  }
}
