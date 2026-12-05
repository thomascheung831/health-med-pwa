import { getDefaultIntervalHours } from './healthHelpers';

export interface ParsedLabelResult {
  name?: string;
  dosage?: string;
  timesPerDay?: number;
  intervalHours?: number;
  totalQuantity?: number;
  notes?: string;
  rawText?: string;
  engine: 'gemini' | 'ocr';
}

const VALID_INTERVALS = [3, 4, 6, 8, 12];

function normalizeInterval(hours?: number, timesPerDay?: number): number | undefined {
  if (!hours || Number.isNaN(hours)) {
    return timesPerDay ? getDefaultIntervalHours(timesPerDay) : undefined;
  }
  if (timesPerDay === 1) return 24;
  // Snap to closest supported interval option if close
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

/**
 * 方案 A：使用用家自備嘅 Gemini API Key（Gemini 2.5 Flash Vision）精準辨識香港藥袋標籤
 */
export async function scanLabelWithGemini(
  imageDataUrl: string,
  apiKey: string
): Promise<ParsedLabelResult> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    throw new Error('請先輸入 Gemini API Key，或改用「本機離線 OCR」辨識。');
  }

  const match = imageDataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) {
    throw new Error('圖片格式不支援，請重新拍攝或揀選藥袋相片。');
  }
  const mimeType = match[1];
  const base64Data = match[2];

  const prompt = `你係香港專業藥劑師助手。請仔細閱讀呢張香港醫院（例如醫管局 HA）或診所藥袋／藥盒標籤相片，提取服藥指示，並只回傳純 JSON（不要 Markdown 程式碼標記）：

{
  "name": "藥物名稱（如有中英文請寫最清晰嘅名，例如：降血壓藥 Amlodipine 5mg，睇唔到就留空字串）",
  "dosage": "每次劑量，請優先對應以下標準選項之一：'半粒'、'1 粒'、'1 粒半'、'2 粒'、'3 粒'、'1 包'、'5ml（1 匙）'、'10ml（2 匙）'；如屬其他劑量請簡潔寫出（如 '4 粒'），睇唔到留空字串",
  "timesPerDay": 每日服用次數整數（1 至 6，睇唔到回傳 null）,
  "intervalHours": 每次相隔小時數整數（例如 4、6、8、12，若標籤無寫明可按次數推斷或回傳 null）,
  "totalQuantity": 此藥袋總粒數或總包數（數字，例如 30，睇唔到回傳 null）,
  "notes": "重要服藥備註（繁體中文香港用語，例如：飯後服用、空肚服、切勿咬碎、可能令人昏昏欲睡，睇唔到留空字串）"
}`;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
    cleanKey
  )}`;

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: prompt },
            { inline_data: { mime_type: mimeType, data: base64Data } },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    if (res.status === 400 || res.status === 403) {
      throw new Error('Gemini API Key 無效或未啟用，請檢查 Key 是否正確。');
    }
    if (res.status === 429) {
      throw new Error('API 免費額度暫時用完，請稍後再試或改用「本機離線 OCR」。');
    }
    throw new Error(`AI 辨識失敗（${res.status}）${errBody ? '，請檢查網絡連線' : ''}`);
  }

  const json = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const rawContent = json.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
  if (!rawContent) {
    throw new Error('AI 未能從圖片讀出內容，請確保藥袋文字清晰無反光。');
  }

  const cleaned = rawContent.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
  const parsed = JSON.parse(cleaned) as {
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
    engine: 'gemini',
  };
}

/**
 * 方案 B：純瀏覽器本機 OCR（Tesseract.js，免 API Key）+ 香港藥袋標籤文字解析器
 */
export async function scanLabelWithLocalOCR(
  imageDataUrl: string,
  onProgress?: (pct: number) => void
): Promise<ParsedLabelResult> {
  onProgress?.(5);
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
    } = await worker.recognize(imageDataUrl);
    onProgress?.(100);
    return parseHKLabelText(text);
  } finally {
    await worker.terminate();
  }
}

/**
 * 解析香港醫院／診所藥袋常見中英文標籤文字
 */
export function parseHKLabelText(rawText: string): ParsedLabelResult {
  const text = (rawText || '').replace(/\r/g, '\n');
  const upper = text.toUpperCase();
  const compact = text.replace(/\s+/g, '');

  // 1. 解析每次劑量
  let dosage: string | undefined;
  if (/半\s*粒|0\.5\s*粒|HALF\s*(TAB|CAP)/i.test(text)) {
    dosage = '半粒';
  } else if (/[一1]\s*粒\s*半|1\.5\s*粒/i.test(text)) {
    dosage = '1 粒半';
  } else if (/每次\s*[三3]\s*[粒丸片顆]|TAKE\s*3\s*(TAB|CAP)/i.test(text)) {
    dosage = '3 粒';
  } else if (/每次\s*[兩二2]\s*[粒丸片顆]|TAKE\s*2\s*(TAB|CAP)/i.test(text)) {
    dosage = '2 粒';
  } else if (/每次\s*[一1]\s*[粒丸片顆]|TAKE\s*1\s*(TAB|CAP)/i.test(text)) {
    dosage = '1 粒';
  } else if (/每次\s*[一1]\s*包|1\s*SACHET/i.test(text)) {
    dosage = '1 包';
  } else if (/10\s*ML|2\s*匙|兩匙/i.test(text)) {
    dosage = '10ml（2 匙）';
  } else if (/5\s*ML|1\s*匙|一匙/i.test(text)) {
    dosage = '5ml（1 匙）';
  }

  // 2. 解析每日服用次數
  let timesPerDay: number | undefined;
  if (/每日[六6]次|每天[六6]次|6\s*TIMES\s*DAILY/i.test(compact) || /6\s*TIMES/i.test(upper)) {
    timesPerDay = 6;
  } else if (/每日[五5]次|每天[五5]次|5\s*TIMES\s*DAILY/i.test(compact)) {
    timesPerDay = 5;
  } else if (
    /每日[四4]次|每天[四4]次|一日[四4]次/.test(compact) ||
    /\b(QDS|QID|FOUR\s*TIMES|4\s*TIMES)\b/i.test(upper)
  ) {
    timesPerDay = 4;
  } else if (
    /每日[三3]次|每天[三3]次|一日[三3]次/.test(compact) ||
    /\b(TDS|TID|THREE\s*TIMES|3\s*TIMES)\b/i.test(upper)
  ) {
    timesPerDay = 3;
  } else if (
    /每日[兩二2]次|每天[兩二2]次|一日[兩二2]次/.test(compact) ||
    /\b(BD|BID|TWICE\s*DAILY|2\s*TIMES)\b/i.test(upper)
  ) {
    timesPerDay = 2;
  } else if (
    /每日[一1]次|每天[一1]次|一日[一1]次/.test(compact) ||
    /\b(OD|ONCE\s*DAILY|1\s*TIME\s*DAILY)\b/i.test(upper)
  ) {
    timesPerDay = 1;
  }

  // 3. 解析相隔小時數
  let intervalHours: number | undefined;
  const hourMatch =
    text.match(/每\s*([3468]|12|三|四|六|八|十二)\s*小時/) ||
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
    text.match(/(?:共|總數|總量|QTY|QUANTITY|#)\s*[:：]?\s*(\d{1,3})\s*(?:粒|丸|片|包|TABS?|CAPS?)?/i) ||
    text.match(/(\d{2,3})\s*(?:粒|丸|片|TABS?|CAPS?)/i);
  if (qtyMatch) {
    const n = Number(qtyMatch[1]);
    if (n >= 1 && n <= 500) totalQuantity = n;
  }

  // 5. 提取常見服藥注意事項
  const noteHits: string[] = [];
  if (/飯後|AFTER\s*MEAL|AFTER\s*FOOD/i.test(text)) noteHits.push('飯後服用');
  if (/飯前|空肚|空腹|BEFORE\s*MEAL|EMPTY\s*STOMACH/i.test(text)) noteHits.push('飯前／空肚服用');
  if (/睡前|BEDTIME|AT\s*NIGHT/i.test(text)) noteHits.push('睡前服用');
  if (/切勿咬碎|不可咬碎|整粒吞服|SWALLOW\s*WHOLE|DO\s*NOT\s*CHEW/i.test(text)) noteHits.push('切勿咬碎，整粒吞服');
  if (/昏昏欲睡|睡意|DROWSY|DROWSINESS/i.test(text)) noteHits.push('可能令人昏昏欲睡');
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
      /[A-Za-z]{4,}.*(\d+\s*(mg|mcg|g|ml)|tab|cap)/i.test(l) &&
      !/hospital|clinic|patient|hkid|date|daily|times/i.test(l)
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
