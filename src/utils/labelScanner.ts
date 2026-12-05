import { getDefaultIntervalHours } from './healthHelpers';

export interface ParsedLabelResult {
  officialName?: string;
  dosage?: string;
  timesPerDay?: number;
  intervalHours?: number;
  totalQuantity?: number;
  notes?: string;
  rawText?: string;
}

export interface ParsedBPResult {
  systolic?: number;
  diastolic?: number;
  pulse?: number;
  rawText?: string;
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

/**
 * 圖像前處理：
 * 1. 若開啟 filterColoredPen，先濾走藥袋上常見嘅藍／紅原子筆手寫字跡（保留純黑／深灰列印文字），減少手寫筆記干擾 OCR！
 * 2. 轉為高對比灰階並拉開黑白對比，提升醫院熱感紙細字嘅準確度。
 */
function preprocessImageForOCR(
  imageDataUrl: string,
  filterColoredPen = true
): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onerror = () => resolve(imageDataUrl);
    img.onload = () => {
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

      const lum = new Uint8Array(width * height);
      const hist = new Uint32Array(256);
      for (let i = 0, p = 0; i < data.length; i += 4, p++) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];

        // 偵測藍色或紅色原子筆／印章墨水（飽和度高、非黑灰色），直接漂白為底色
        let isColoredPen = false;
        if (filterColoredPen) {
          const isBluePen = b - r > 22 && b - g > 8;
          const isRedPen = r - g > 28 && r - b > 22;
          const isGreenPen = g - r > 25 && g - b > 25;
          isColoredPen = isBluePen || isRedPen || isGreenPen;
        }

        const y = isColoredPen
          ? 255
          : Math.round(0.299 * r + 0.587 * g + 0.114 * b);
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
      for (let i = 0, p = 0; i < data.length; i += 4, p++) {
        let norm = (lum[p] - minVal) / range;
        norm = Math.max(0, Math.min(1, norm));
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
 * 增強版純瀏覽器本機 OCR（高對比前處理 + Tesseract.js 繁中/英文，完全免費免設定）
 */
export async function scanLabelWithLocalOCR(
  imageDataUrl: string,
  onProgress?: (pct: number) => void,
  filterColoredPen = true
): Promise<ParsedLabelResult> {
  onProgress?.(5);
  const enhancedImage = await preprocessImageForOCR(imageDataUrl, filterColoredPen);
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

  // 6. 嘗試提取藥名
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
    officialName: name,
    dosage,
    timesPerDay,
    intervalHours,
    totalQuantity,
    notes: noteHits.length > 0 ? noteHits.join('、') : undefined,
    rawText: text.trim(),
  };
}

/**
 * 免費本機 OCR 讀取血壓計液晶螢幕數值（上壓 SYS、下壓 DIA、脈搏 PULSE）
 */
export async function scanBPMonitorWithLocalOCR(
  imageDataUrl: string,
  onProgress?: (pct: number) => void
): Promise<ParsedBPResult> {
  onProgress?.(8);
  const enhancedImage = await preprocessImageForOCR(imageDataUrl, false);
  onProgress?.(18);

  const { createWorker } = await import('tesseract.js');
  // English-only pack is lightweight (~2MB) and much faster/cleaner for LCD digits
  const worker = await createWorker('eng', 1, {
    logger: (m) => {
      if (m.status === 'recognizing text' && typeof m.progress === 'number') {
        onProgress?.(Math.min(98, Math.max(20, Math.round(m.progress * 100))));
      }
    },
  });

  try {
    const {
      data: { text },
    } = await worker.recognize(enhancedImage);
    onProgress?.(100);
    return parseBPMonitorText(text);
  } finally {
    await worker.terminate();
  }
}

/**
 * 從血壓計螢幕 OCR 文字中提取「上壓 / 下壓 / 脈搏」
 */
export function parseBPMonitorText(rawText: string): ParsedBPResult {
  const text = (rawText || '').replace(/\r/g, '\n');
  const upper = text.toUpperCase();

  let systolic: number | undefined;
  let diastolic: number | undefined;
  let pulse: number | undefined;

  // 1. 優先嘗試配對帶標籤嘅數值（如 SYS 128, DIA 78, PUL 72）
  const sysMatch = upper.match(/SYS[^\d]{0,12}(\d{2,3})/);
  const diaMatch = upper.match(/DIA[^\d]{0,12}(\d{2,3})/);
  const pulMatch = upper.match(/(?:PUL|PULSE|HR|BPM)[^\d]{0,12}(\d{2,3})/);

  if (sysMatch) {
    const v = Number(sysMatch[1]);
    if (v >= 70 && v <= 250) systolic = v;
  }
  if (diaMatch) {
    const v = Number(diaMatch[1]);
    if (v >= 40 && v <= 150) diastolic = v;
  }
  if (pulMatch) {
    const v = Number(pulMatch[1]);
    if (v >= 35 && v <= 200) pulse = v;
  }

  // 2. 若未能透過標籤完整配對，按由上至下嘅數字順序推斷（家用血壓計標準排列：上壓 -> 下壓 -> 脈搏）
  if (!systolic || !diastolic || !pulse) {
    // 先移除時間格式 (如 08:30) 與日期格式 (如 12/05)，避免誤當血壓
    const scrubbed = text
      .replace(/\b\d{1,2}:\d{2}\b/g, ' ')
      .replace(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g, ' ');

    const nums = Array.from(scrubbed.matchAll(/\b(\d{2,3})\b/g))
      .map((m) => Number(m[1]))
      .filter((n) => n >= 35 && n <= 250);

    // 尋找最合理嘅 (上壓, 下壓) 組合：上壓 80-240，下壓 40-145，且 上壓 - 下壓 >= 15
    if (!systolic || !diastolic) {
      for (let i = 0; i < nums.length - 1; i++) {
        const a = nums[i];
        const b = nums[i + 1];
        if (a >= 80 && a <= 240 && b >= 40 && b <= 145 && a - b >= 15) {
          systolic = systolic ?? a;
          diastolic = diastolic ?? b;
          if (!pulse && i + 2 < nums.length) {
            const c = nums[i + 2];
            if (c >= 35 && c <= 200) pulse = c;
          }
          break;
        }
      }
    }

    // 若上壓同下壓都有，剩餘數字搵脈搏
    if (systolic && diastolic && !pulse) {
      const remaining = nums.filter((n) => n !== systolic && n !== diastolic);
      const plausiblePulse = remaining.find((n) => n >= 40 && n <= 160);
      if (plausiblePulse) pulse = plausiblePulse;
    }
  }

  // 確保合理性：下壓不可大於或等於上壓
  if (systolic && diastolic && diastolic >= systolic) {
    diastolic = undefined;
  }

  return {
    systolic,
    diastolic,
    pulse,
    rawText: text.trim(),
  };
}
