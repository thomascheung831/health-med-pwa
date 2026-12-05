import { AIProviderType } from '../types/health';
import { getDefaultIntervalHours } from './healthHelpers';

export interface ParsedLabelResult {
  name?: string;
  dosage?: string;
  timesPerDay?: number;
  intervalHours?: number;
  totalQuantity?: number;
  notes?: string;
  rawText?: string;
  engine: 'ai' | 'ocr';
}

export interface AIScanConfig {
  provider: AIProviderType;
  apiKey: string;
  model?: string;
  baseUrl?: string;
}

const VALID_INTERVALS = [3, 4, 6, 8, 12];

function normalizeInterval(hours?: number, timesPerDay?: number): number | undefined {
  if (!hours || Number.isNaN(hours)) {
    return timesPerDay ? getDefaultIntervalHours(timesPerDay) : undefined;
  }
  if (timesPerDay === 1) return 24;
  let best = VALID_INTERVALS[0];
  let bestDiff = Math.abs(hours - best);
  for (const candidate of VALID_INTERVALS) {
    const diff = Math.abs(hours - candidate);
    if (diff < bestDiff) {
      best = candidate;
      bestDiff = diff;
    }
  }
  return best;
}

const LABEL_EXTRACTION_PROMPT = `你係香港專業藥劑師助手。請仔細閱讀呢張香港醫院（例如醫管局 HA）或診所藥袋／藥盒標籤相片，提取服藥指示，並只回傳純 JSON（不要 Markdown 程式碼標記）：

{
  "name": "藥物名稱（如有中英文請寫最清晰嘅名，例如：降血壓藥 Amlodipine 5mg，睇唔到就留空字串）",
  "dosage": "每次劑量，請優先對應以下標準選項之一：'半粒'、'1 粒'、'1 粒半'、'2 粒'、'3 粒'、'1 包'、'5ml（1 匙）'、'10ml（2 匙）'；如屬其他劑量請簡潔寫出（如 '4 粒'），睇唔到留空字串",
  "timesPerDay": 每日服用次數整數（1 至 6，睇唔到回傳 null）,
  "intervalHours": 每次相隔小時數整數（例如 4、6、8、12，若標籤無寫明可按次數推斷或回傳 null）,
  "totalQuantity": 此藥袋總粒數或總包數（數字，例如 30，睇唔到回傳 null）,
  "notes": "重要服藥備註（繁體中文香港用語，例如：飯後服用、空肚服、切勿咬碎、可能令人昏昏欲睡，睇唔到留空字串）"
}`;

function parseAIJsonResponse(rawContent: string): ParsedLabelResult {
  const cleaned = rawContent
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();
  const jsonStart = cleaned.indexOf('{');
  const jsonEnd = cleaned.lastIndexOf('}');
  const jsonSlice =
    jsonStart >= 0 && jsonEnd > jsonStart ? cleaned.slice(jsonStart, jsonEnd + 1) : cleaned;

  const parsed = JSON.parse(jsonSlice) as {
    name?: string;
    dosage?: string;
    timesPerDay?: number | null;
    intervalHours?: number | null;
    totalQuantity?: number | null;
    notes?: string;
  };

  const timesPerDay =
    typeof parsed.timesPerDay === 'number' && parsed.timesPerDay >= 1 && parsed.timesPerDay <= 6
      ? Math.round(parsed.timesPerDay)
      : undefined;

  const intervalHours = normalizeInterval(
    typeof parsed.intervalHours === 'number' ? parsed.intervalHours : undefined,
    timesPerDay
  );

  const totalQuantity =
    typeof parsed.totalQuantity === 'number' && parsed.totalQuantity > 0
      ? parsed.totalQuantity
      : undefined;

  return {
    name: parsed.name?.trim() || undefined,
    dosage: parsed.dosage?.trim() || undefined,
    timesPerDay,
    intervalHours,
    totalQuantity,
    notes: parsed.notes?.trim() || undefined,
    engine: 'ai',
  };
}

/**
 * 方案 A：使用香港免 VPN 可用嘅 AI 視覺 API（OpenRouter / 阿里雲 Qwen-VL / SiliconFlow / Gemini）
 */
export async function scanLabelWithAI(
  imageDataUrl: string,
  config: AIScanConfig
): Promise<ParsedLabelResult> {
  const cleanKey = config.apiKey.trim();
  if (!cleanKey) {
    throw new Error('請先輸入 API Key，或改用「增強版離線 OCR（免 Key）」辨識。');
  }

  // 1. Google Gemini Direct (for non-HK / VPN users)
  if (config.provider === 'gemini') {
    const match = imageDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (!match) throw new Error('圖片格式不支援，請重新拍攝或揀選藥袋標籤相片。');
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      config.model || 'gemini-2.5-flash'
    )}:generateContent?key=${encodeURIComponent(cleanKey)}`;

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: LABEL_EXTRACTION_PROMPT },
              { inline_data: { mime_type: match[1], data: match[2] } },
            ],
          },
        ],
        generationConfig: { temperature: 0.1, responseMimeType: 'application/json' },
      }),
    });

    if (!res.ok) {
      if (res.status === 400 || res.status === 403) {
        throw new Error('Gemini API Key 無效或香港地區受限，建議轉用 OpenRouter（香港免 VPN）。');
      }
      throw new Error(`AI 辨識失敗（${res.status}）`);
    }

    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawContent = json.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    if (!rawContent) throw new Error('AI 未能從圖片讀出內容，請確保藥袋文字清晰。');
    return parseAIJsonResponse(rawContent);
  }

  // 2. OpenRouter (HK-accessible without VPN!) or Custom OpenAI-compatible Vision API (Qwen-VL / SiliconFlow / etc.)
  const endpoint =
    config.provider === 'custom' && config.baseUrl?.trim()
      ? config.baseUrl.trim()
      : 'https://openrouter.ai/api/v1/chat/completions';

  const model =
    config.model?.trim() ||
    (config.provider === 'openrouter' ? 'qwen/qwen2.5-vl-72b-instruct' : 'Qwen/Qwen2.5-VL-72B-Instruct');

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${cleanKey}`,
  };
  if (config.provider === 'openrouter') {
    headers['HTTP-Referer'] = window.location.origin;
    headers['X-Title'] = '安心健康簿';
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model,
      temperature: 0.1,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: LABEL_EXTRACTION_PROMPT },
            { type: 'image_url', image_url: { url: imageDataUrl } },
          ],
        },
      ],
    }),
  });

  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw new Error('API Key 無效或權限不足，請檢查 Key 是否正確。');
    }
    if (res.status === 402 || res.status === 429) {
      throw new Error('API 額度暫時不足或超出頻率限制，請稍後再試或改用「增強版離線 OCR」。');
    }
    throw new Error(`AI 辨識失敗（${res.status}），請檢查網絡或模型設定。`);
  }

  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const rawContent = json.choices?.[0]?.message?.content ?? '';
  if (!rawContent) {
    throw new Error('AI 未能從圖片讀出內容，請確保藥袋文字清晰無反光。');
  }
  return parseAIJsonResponse(rawContent);
}

/**
 * 圖像前處理：將藥袋相片轉為高對比灰階並拉開黑白對比，大幅提升本機 OCR 對醫院熱感紙細字嘅準確度
 */
function preprocessImageForOCR(imageDataUrl: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onerror = () => resolve(imageDataUrl);
    img.onload = () => {
      // Scale up small images to ~1400px width for optimal Tesseract DPI
      const targetMax = 1400;
      let width = img.width;
      let height = img.height;
      const longest = Math.max(width, height);
      if (longest < targetMax) {
        const ratio = Math.min(2, targetMax / longest);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(imageDataUrl);
        return;
      }

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);

      const imgData = ctx.getImageData(0, 0, width, height);
      const data = imgData.data;

      // Pass 1: convert to luminance and find 2nd–98th percentile range for auto contrast stretch
      const lum = new Uint8Array(width * height);
      const hist = new Uint32Array(256);
      for (let i = 0, p = 0; i < data.length; i += 4, p++) {
        const y = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
        lum[p] = y;
        hist[y]++;
      }

      const total = width * height;
      let minVal = 0;
      let maxVal = 255;
      let acc = 0;
      for (let i = 0; i < 256; i++) {
        acc += hist[i];
        if (acc >= total * 0.03) {
          minVal = i;
          break;
        }
      }
      acc = 0;
      for (let i = 255; i >= 0; i--) {
        acc += hist[i];
        if (acc >= total * 0.03) {
          maxVal = i;
          break;
        }
      }

      const range = Math.max(20, maxVal - minVal);
      // Pass 2: high-contrast stretch + gentle S-curve to make ink darker and paper whiter
      for (let i = 0, p = 0; i < data.length; i += 4, p++) {
        let norm = (lum[p] - minVal) / range;
        norm = Math.max(0, Math.min(1, norm));
        // Gentle S-curve contrast boost
        const boosted = norm < 0.5 ? 2 * norm * norm : 1 - 2 * (1 - norm) * (1 - norm);
        const v = Math.round(boosted * 255);
        data[i] = v;
        data[i + 1] = v;
        data[i + 2] = v;
        data[i + 3] = 255;
      }

      ctx.putImageData(imgData, 0, 0);
      resolve(canvas.toDataURL('image/png'));
    };
    img.src = imageDataUrl;
  });
}

/**
 * 方案 B：增強版純瀏覽器本機 OCR（高對比前處理 + Tesseract.js 繁中/英文，完全免費免 Key）
 */
export async function scanLabelWithLocalOCR(
  imageDataUrl: string,
  onProgress?: (pct: number) => void
): Promise<ParsedLabelResult> {
  onProgress?.(5);
  const enhancedImage = await preprocessImageForOCR(imageDataUrl);
  onProgress?.(12);

  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker(['chi_tra', 'eng'], 1, {
    logger: (m) => {
      if (m.status === 'recognizing text' && typeof m.progress === 'number') {
        onProgress?.(Math.min(98, Math.max(15, Math.round(m.progress * 100))));
      }
    },
  });

  try {
    const {
      data: { text },
    } = await worker.recognize(enhancedImage);
    onProgress?.(100);
    return parseHKLabelText(text);
  } finally {
    await worker.terminate();
  }
}

/**
 * 解析香港醫院（醫管局 HA）及私家診所藥袋常見中英文標籤文字
 */
export function parseHKLabelText(rawText: string): ParsedLabelResult {
  const text = (rawText || '').replace(/\r/g, '\n');
  const upper = text.toUpperCase();
  const compact = text.replace(/\s+/g, '');

  // 1. 解析每次劑量
  let dosage: string | undefined;
  if (/半\s*[粒丸片顆]|0\.5\s*[粒丸片]|HALF\s*(TAB|CAP|TABLET|CAPSULE)/i.test(text)) {
    dosage = '半粒';
  } else if (/[一1]\s*[粒丸片]\s*半|1\.5\s*[粒丸片]/i.test(text)) {
    dosage = '1 粒半';
  } else if (/(?:每次|每次服|服)\s*[三3]\s*[粒丸片顆]|TAKE\s*3\s*(TAB|CAP)/i.test(text)) {
    dosage = '3 粒';
  } else if (/(?:每次|每次服|服)\s*[兩二2]\s*[粒丸片顆]|TAKE\s*2\s*(TAB|CAP)/i.test(text)) {
    dosage = '2 粒';
  } else if (/(?:每次|每次服|服)\s*[一1]\s*[粒丸片顆]|TAKE\s*1\s*(TAB|CAP)/i.test(text)) {
    dosage = '1 粒';
  } else if (/(?:每次|每次服|服)\s*[一1]\s*包|1\s*SACHET/i.test(text)) {
    dosage = '1 包';
  } else if (/10\s*ML|[兩二2]\s*匙/i.test(text)) {
    dosage = '10ml（2 匙）';
  } else if (/5\s*ML|[一1]\s*匙/i.test(text)) {
    dosage = '5ml（1 匙）';
  }

  // 2. 解析每日服用次數
  let timesPerDay: number | undefined;
  if (/(?:每日|每天|一日|日服)[六6]次|6\s*TIMES/i.test(compact) || /6\s*TIMES/i.test(upper)) {
    timesPerDay = 6;
  } else if (/(?:每日|每天|一日|日服)[五5]次|5\s*TIMES/i.test(compact)) {
    timesPerDay = 5;
  } else if (
    /(?:每日|每天|一日|日服)[四4]次/.test(compact) ||
    /\b(QDS|QID|FOUR\s*TIMES|4\s*TIMES)\b/i.test(upper)
  ) {
    timesPerDay = 4;
  } else if (
    /(?:每日|每天|一日|日服)[三3]次/.test(compact) ||
    /\b(TDS|TID|THREE\s*TIMES|3\s*TIMES)\b/i.test(upper)
  ) {
    timesPerDay = 3;
  } else if (
    /(?:每日|每天|一日|日服)[兩二2]次/.test(compact) ||
    /\b(BD|BID|TWICE\s*DAILY|2\s*TIMES)\b/i.test(upper)
  ) {
    timesPerDay = 2;
  } else if (
    /(?:每日|每天|一日|日服)[一1]次/.test(compact) ||
    /\b(OD|ONCE\s*DAILY|1\s*TIME\s*DAILY|DAILY)\b/i.test(upper)
  ) {
    timesPerDay = 1;
  }

  // 3. 解析相隔小時數
  let intervalHours: number | undefined;
  const hourMatch =
    text.match(/每\s*([3468]|12|三|四|六|八|十二)\s*(?:小時|個鐘)/) ||
    upper.match(/\bQ(3|4|6|8|12)H\b/) ||
    upper.match(/EVERY\s*(3|4|6|8|12)\s*HOUR/);
  if (hourMatch) {
    const mapCn: Record<string, number> = { 三: 3, 四: 4, 六: 6, 八: 8, 十二: 12 };
    const token = hourMatch[1];
    intervalHours = mapCn[token] ?? Number(token);
  }
  intervalHours = normalizeInterval(intervalHours, timesPerDay);

  // 4. 解析總粒數
  let totalQuantity: number | undefined;
  const qtyMatch =
    text.match(/(?:共|總共|總數|總量|QTY|QUANTITY|#|X)\s*[:：]?\s*(\d{1,3})\s*(?:粒|丸|片|包|TABS?|CAPS?|'S)?/i) ||
    text.match(/(\d{2,3})\s*(?:粒|丸|片|包|TABS?|CAPS?|'S)/i);
  if (qtyMatch) {
    const n = Number(qtyMatch[1]);
    if (n >= 1 && n <= 500) totalQuantity = n;
  }

  // 5. 提取常見服藥注意事項
  const noteHits: string[] = [];
  if (/飯後|餐後|飽肚|AFTER\s*MEAL|AFTER\s*FOOD/i.test(text)) noteHits.push('飯後服用');
  if (/飯前|餐前|空肚|空腹|BEFORE\s*MEAL|EMPTY\s*STOMACH/i.test(text)) noteHits.push('飯前／空肚服用');
  if (/睡前|臨睡|BEDTIME|AT\s*NIGHT/i.test(text)) noteHits.push('睡前服用');
  if (/切勿咬碎|不可咬碎|整粒吞服|SWALLOW\s*WHOLE|DO\s*NOT\s*CHEW/i.test(text)) noteHits.push('切勿咬碎，整粒吞服');
  if (/昏昏欲睡|睡意|眼瞓|DROWSY|DROWSINESS/i.test(text)) noteHits.push('可能令人昏昏欲睡');
  if (/西柚|GRAPEFRUIT/i.test(text)) noteHits.push('避免進食西柚');
  if (/飲酒|酒精|ALCOHOL/i.test(text)) noteHits.push('服藥期間避免飲酒');

  // 6. 嘗試提取藥名（優先揀含 mg / mcg / tablet / capsule 嘅英文藥名行）
  let name: string | undefined;
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length >= 3);
  const drugLine = lines.find(
    (l) =>
      /[A-Za-z]{4,}.*(\d+\s*(mg|mcg|g|ml)|tab|cap|syr)/i.test(l) &&
      !/hospital|clinic|patient|hkid|date|daily|times|authority/i.test(l)
  );
  if (drugLine) {
    name = drugLine.slice(0, 48);
  }

  return {
    name,
    dosage,
    timesPerDay,
    intervalHours,
    totalQuantity,
    notes: noteHits.length > 0 ? noteHits.join('、') : undefined,
    rawText: text.trim(),
    engine: 'ocr',
  };
}
