import { BloodPressureRecord, MedLog, Medication } from '../types/health';

export function getCurrentTimeHHMM(date: Date = new Date()): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function hhmmToMinutes(hhmm: string): number {
  const [hh, mm] = (hhmm || '08:00').split(':').map(Number);
  return (hh || 0) * 60 + (mm || 0);
}

export function minutesToHHMM(totalMinutes: number): { hhmm: string; isNextDay: boolean } {
  const isNextDay = totalMinutes >= 24 * 60;
  const wrapped = ((totalMinutes % (24 * 60)) + 24 * 60) % (24 * 60);
  const hh = String(Math.floor(wrapped / 60)).padStart(2, '0');
  const mm = String(wrapped % 60).padStart(2, '0');
  return { hhmm: `${hh}:${mm}`, isNextDay };
}

export interface EffectiveDoseSlot {
  doseIndex: number;
  originalTime: string;
  effectiveTime: string;
  effectiveMinutes: number;
  isNextDay: boolean;
  isRescheduled: boolean;
  log?: MedLog;
}

/**
 * 從劑量文字解析每次服用數值（如「半粒」-> 0.5、「1 粒半」-> 1.5、「2 粒」-> 2）
 */
export function parseDosageQuantity(dosage: string): number {
  const s = (dosage || '').trim();
  if (s === '半粒' || s.startsWith('半')) return 0.5;
  if (s.includes('1 粒半') || s.includes('1粒半') || s.includes('一粒半')) return 1.5;
  if (s.includes('2 粒半') || s.includes('2粒半') || s.includes('兩粒半')) return 2.5;
  const match = s.match(/(\d+(?:\.\d+)?)/);
  if (match) {
    const val = parseFloat(match[1]);
    if (!Number.isNaN(val) && val > 0) return val;
  }
  return 1;
}

export function getMedStartDate(med: Medication): string {
  if (med.startDate) return med.startDate;
  if (med.createdAt) {
    const d = new Date(med.createdAt);
    if (!Number.isNaN(d.getTime())) return toLocalDateKey(d);
  }
  return toLocalDateKey();
}

export interface MedStockInfo {
  totalQuantity: number;
  remaining: number;
  dailyUsage: number;
  daysLeft: number;
  /** 最後一日仲有藥食嘅日期 (YYYY-MM-DD)，若已食完則為 null */
  lastDoseDate: string | null;
  /** 預計完全食完（變為 0 粒）嘅日期 (YYYY-MM-DD) */
  estimatedRunOutDate: string;
  status: 'ok' | 'low' | 'empty';
}

/**
 * 根據藥物總存量、每次劑量、每日次數及「實際已打卡次數」扣減計算剩餘藥量及預計食完日期。
 * 注意：只會按實際打卡紀錄扣減（若病人因不適停食 1-2 日，未打卡嘅藥唔會被扣走）。
 */
export function getMedicationStockInfo(
  med: Medication,
  allMedLogs: MedLog[]
): MedStockInfo | null {
  if (!med.totalQuantity || med.totalQuantity <= 0) return null;
  const perDose = med.quantityPerDose ?? parseDosageQuantity(med.dosage);
  const dosesPerDay = med.doseTimes?.length || med.timesPerDay || 1;
  const dailyUsage = Number((perDose * dosesPerDay).toFixed(2));
  const sinceTs = new Date(med.stockUpdatedAt || med.createdAt || 0).getTime();

  const takenSinceStock = allMedLogs.filter(
    (l) => l.medicationId === med.id && new Date(l.takenAt).getTime() >= sinceTs - 60000
  ).length;

  const remaining = Math.max(0, Number((med.totalQuantity - takenSinceStock * perDose).toFixed(1)));
  const todayKey = toLocalDateKey();

  if (remaining <= 0 || dailyUsage <= 0) {
    return {
      totalQuantity: med.totalQuantity,
      remaining: 0,
      dailyUsage,
      daysLeft: 0,
      lastDoseDate: null,
      estimatedRunOutDate: todayKey,
      status: 'empty',
    };
  }

  // 計算今日剩餘未食嘅次數會消耗幾多粒，從而精準推算最後一日有藥嘅日期 (lastDoseDate)
  const todayLogs = allMedLogs.filter((l) => l.date === todayKey && l.medicationId === med.id);
  const todayStartDate = getMedStartDate(med);
  let todayScheduledCount = dosesPerDay;
  if (todayKey === todayStartDate) {
    const baseTimes = med.doseTimes?.length ? med.doseTimes : [med.firstDoseTime || '08:00'];
    const firstMin = hhmmToMinutes(med.firstDoseTime || baseTimes[0] || '08:00');
    todayScheduledCount = baseTimes.filter(
      (t, idx) => idx === 0 || hhmmToMinutes(t) >= firstMin
    ).length;
  }
  const todayUntakenCount = Math.max(0, todayScheduledCount - todayLogs.length);
  const todayNeededPills = todayUntakenCount * perDose;

  let lastDoseDate: string;
  if (remaining <= todayNeededPills) {
    lastDoseDate = todayKey;
  } else {
    const afterTodayRemaining = remaining - todayNeededPills;
    const extraFullDays = Math.ceil(afterTodayRemaining / dailyUsage);
    lastDoseDate = shiftDateKey(todayKey, extraFullDays);
  }

  const daysLeft = Math.ceil(remaining / dailyUsage);
  const estimatedRunOutDate = shiftDateKey(lastDoseDate, 1);

  let status: 'ok' | 'low' | 'empty' = 'ok';
  if (remaining <= 0) {
    status = 'empty';
  } else if (daysLeft <= 3 || remaining <= dailyUsage * 3) {
    status = 'low';
  }

  return {
    totalQuantity: med.totalQuantity,
    remaining,
    dailyUsage,
    daysLeft,
    lastDoseDate,
    estimatedRunOutDate,
    status,
  };
}

/**
 * 計算某隻藥喺指定日期嘅實際有效食藥時間表：
 * 1. 若 selectedDate 早於藥物首次登記日 (startDate)，回傳空陣列。
 * 2. 若藥物有設定總存量 (totalQuantity)，且 selectedDate 為未來日期並已超過最後有藥日期 (lastDoseDate)，回傳空陣列（不再顯示已食完嘅藥）。
 * 3. 若 selectedDate 正好係首次登記日，跨過午夜嘅時段屬於翌日而非當日早上。
 * 4. 若某次因故延遲咗食藥，系統會自動按該藥嘅相隔小時數 (intervalHours) 順延後續未食嘅提醒時間。
 */
export function getEffectiveDoseSchedule(
  med: Medication,
  medLogsForDate: MedLog[],
  selectedDate?: string,
  stockInfo?: MedStockInfo | null,
  prevDayLogs?: MedLog[]
): EffectiveDoseSlot[] {
  const startDate = getMedStartDate(med);
  if (selectedDate && selectedDate < startDate) {
    return [];
  }

  // 若為未來日期且已超過剩餘藥量可支撐嘅最後一日，不顯示該藥物
  const todayKey = toLocalDateKey();
  if (selectedDate && selectedDate > todayKey && stockInfo) {
    if (!stockInfo.lastDoseDate || selectedDate > stockInfo.lastDoseDate) {
      return [];
    }
  }

  const baseTimes =
    med.doseTimes && med.doseTimes.length > 0
      ? med.doseTimes
      : [med.firstDoseTime || '08:00'];
  const firstMin = hhmmToMinutes(med.firstDoseTime || baseTimes[0] || '08:00');
  const isStartDate = Boolean(selectedDate && selectedDate === startDate);

  const intervalMin = Math.max(
    30,
    Math.round((med.intervalHours || getDefaultIntervalHours(baseTimes.length)) * 60)
  );

  const logByIndex = new Map<number, MedLog>();
  for (const l of medLogsForDate) {
    if (l.medicationId === med.id) {
      logByIndex.set(l.doseIndex, l);
    }
  }

  // 跨日順延檢查：根據該藥物最近一次歷史打卡紀錄（priorLogs）自動推算下一次食藥時間
  // - 每日 1 次：永遠以最近一次實際打卡時間為準（若遲過原定時間，之後每日自動順延至該時間，每次新打卡都會再更新）
  // - 每日多次：若前一日最後一次打卡延遲，計算前次時間 + 間隔是否延後至今日更晚時間
  let minNextTimeMin: number | null = null;
  if (prevDayLogs && prevDayLogs.length > 0 && selectedDate) {
    const priorMedLogs = prevDayLogs
      .filter((l) => l.medicationId === med.id && l.date < selectedDate)
      .sort((a, b) => {
        if (a.date !== b.date) return b.date.localeCompare(a.date);
        return new Date(b.takenAt).getTime() - new Date(a.takenAt).getTime();
      });

    if (priorMedLogs.length > 0) {
      const latestPrior = priorMedLogs[0];
      const prevTakenMin = hhmmToMinutes(formatTimeHHMM(latestPrior.takenAt));
      if (baseTimes.length === 1) {
        // 每日 1 次：跟隨最近一次實際打卡時間順延（如 02:54 -> 03:02 -> 03:07）
        minNextTimeMin = prevTakenMin;
      } else {
        const yesterdayKey = shiftDateKey(selectedDate, -1);
        if (latestPrior.date === yesterdayKey) {
          const carryOverMin = prevTakenMin + intervalMin - 24 * 60;
          if (carryOverMin > 0) {
            minNextTimeMin = carryOverMin;
          }
        }
      }
    }
  }

  const results: EffectiveDoseSlot[] = [];

  for (let i = 0; i < baseTimes.length; i++) {
    const originalTime = baseTimes[i] || '08:00';
    const baseMin = hhmmToMinutes(originalTime);

    // 首次登記當日：若後續時段因跨過午夜而小於首次服用時間（例如 23:50 -> 05:50），屬於翌日而非當日早上
    if (isStartDate && i > 0 && baseMin < firstMin) {
      continue;
    }

    const log = logByIndex.get(i);

    if (log) {
      const takenHHMM = formatTimeHHMM(log.takenAt);
      const takenMin = hhmmToMinutes(takenHHMM);
      const effectiveMin: number =
        minNextTimeMin !== null && minNextTimeMin > baseMin ? minNextTimeMin : baseMin;
      const isRescheduled = effectiveMin > baseMin;
      const fmt = minutesToHHMM(effectiveMin);

      results.push({
        doseIndex: i,
        originalTime,
        effectiveTime: fmt.hhmm,
        effectiveMinutes: effectiveMin,
        isNextDay: fmt.isNextDay,
        isRescheduled,
        log,
      });

      if (takenMin > baseMin) {
        minNextTimeMin = takenMin + intervalMin;
      } else if (minNextTimeMin !== null && takenMin > effectiveMin) {
        minNextTimeMin = takenMin + intervalMin;
      } else {
        minNextTimeMin = null;
      }
    } else {
      const effectiveMin: number =
        minNextTimeMin !== null && minNextTimeMin > baseMin ? minNextTimeMin : baseMin;
      const isRescheduled = effectiveMin > baseMin;
      const fmt = minutesToHHMM(effectiveMin);

      results.push({
        doseIndex: i,
        originalTime,
        effectiveTime: fmt.hhmm,
        effectiveMinutes: effectiveMin,
        isNextDay: fmt.isNextDay,
        isRescheduled,
      });

      if (isRescheduled) {
        minNextTimeMin = effectiveMin + intervalMin;
      }
    }
  }

  return results;
}

/**
 * 根據每日服用次數提供最符合日常作息嘅預設相隔小時數
 */
export function getDefaultIntervalHours(timesPerDay: number): number {
  if (timesPerDay <= 1) return 24;
  if (timesPerDay === 2) return 12;
  if (timesPerDay === 3) return 6;
  if (timesPerDay === 4) return 4;
  return 3;
}

/**
 * 根據「首次服用時間」、「每日服用次數」及「相隔小時數」自動計算每次食藥時間 (HH:mm)
 */
export function calculateDoseTimes(
  firstDoseTime: string,
  timesPerDay: number,
  intervalHours: number
): string[] {
  const [hhStr, mmStr] = (firstDoseTime || '08:00').split(':');
  const startMin = (Number(hhStr) || 0) * 60 + (Number(mmStr) || 0);
  const count = Math.max(1, Math.min(8, Math.round(timesPerDay || 1)));
  const stepMin = Math.max(30, Math.round((intervalHours || getDefaultIntervalHours(count)) * 60));

  const result: string[] = [];
  for (let i = 0; i < count; i++) {
    const totalMin = (startMin + i * stepMin) % (24 * 60);
    const hh = String(Math.floor(totalMin / 60)).padStart(2, '0');
    const mm = String(totalMin % 60).padStart(2, '0');
    result.push(`${hh}:${mm}`);
  }
  return result;
}

/**
 * 根據時鐘時間回傳友善時段標籤（僅作視覺參考，不限制服藥排程）
 */
export function getClockPeriodLabel(hhmm: string): {
  label: string;
  badgeBg: string;
  badgeText: string;
} {
  const hour = Number((hhmm || '08:00').split(':')[0]) || 0;
  if (hour >= 5 && hour < 11) {
    return { label: '早上', badgeBg: 'bg-orange-100', badgeText: 'text-orange-900' };
  }
  if (hour >= 11 && hour < 14) {
    return { label: '中午', badgeBg: 'bg-teal-100', badgeText: 'text-teal-900' };
  }
  if (hour >= 14 && hour < 18) {
    return { label: '下午', badgeBg: 'bg-amber-100', badgeText: 'text-amber-900' };
  }
  if (hour >= 18 && hour < 22) {
    return { label: '晚上', badgeBg: 'bg-indigo-100', badgeText: 'text-indigo-900' };
  }
  return { label: '深夜 / 睡前', badgeBg: 'bg-purple-100', badgeText: 'text-purple-900' };
}

export type BPLevel = 'normal' | 'elevated' | 'high' | 'low';

export interface BPClassification {
  level: BPLevel;
  label: string;
  shortLabel: string;
  advice: string;
  badgeClass: string;
  cardBorderClass: string;
  cardBgClass: string;
  textClass: string;
  dotColor: string;
}

/**
 * 根據香港衞生署及世界衞生組織指引分類血壓狀態
 * - 過高 (高血壓警示): 上壓 >= 140 或 下壓 >= 90
 * - 偏高 (正常偏高): 上壓 120-139 或 下壓 80-89
 * - 偏低: 上壓 < 90 或 下壓 < 60
 * - 正常: 上壓 90-119 且 下壓 60-79
 */
export function classifyBP(systolic: number, diastolic: number): BPClassification {
  if (systolic >= 140 || diastolic >= 90) {
    return {
      level: 'high',
      label: '過高警示',
      shortLabel: '過高',
      advice: '血壓過高！建議靜坐休息 5 分鐘後再量度。如持續過高或感頭暈不適，請盡快求醫。',
      badgeClass: 'bg-red-100 text-red-900 border-red-400',
      cardBorderClass: 'border-red-400',
      cardBgClass: 'bg-red-50',
      textClass: 'text-red-700',
      dotColor: '#DC2626',
    };
  }
  if (systolic >= 120 || diastolic >= 80) {
    return {
      level: 'elevated',
      label: '血壓偏高',
      shortLabel: '偏高',
      advice: '血壓稍微偏高，建議保持少鹽清淡飲食，按時食藥並繼續觀察。',
      badgeClass: 'bg-amber-100 text-amber-950 border-amber-400',
      cardBorderClass: 'border-amber-400',
      cardBgClass: 'bg-amber-50',
      textClass: 'text-amber-700',
      dotColor: '#D97706',
    };
  }
  if (systolic < 90 || diastolic < 60) {
    return {
      level: 'low',
      label: '血壓偏低',
      shortLabel: '偏低',
      advice: '血壓偏低，起身時請放慢動作避免頭暈，如有不適請諮詢醫生。',
      badgeClass: 'bg-sky-100 text-sky-900 border-sky-400',
      cardBorderClass: 'border-sky-400',
      cardBgClass: 'bg-sky-50',
      textClass: 'text-sky-700',
      dotColor: '#0284C7',
    };
  }
  return {
    level: 'normal',
    label: '血壓正常',
    shortLabel: '正常',
    advice: '血壓數值理想！請繼續保持按時服藥及良好作息。',
    badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-400',
    cardBorderClass: 'border-emerald-400',
    cardBgClass: 'bg-emerald-50',
    textClass: 'text-emerald-700',
    dotColor: '#15803D',
  };
}

export function generateId(prefix = 'id'): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function toLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function toDateTimeLocalInput(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${d}T${hh}:${mm}`;
}

export function formatTimeHHMM(isoString: string): string {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '--:--';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

const WEEKDAYS_HK = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

export function formatDateHK(dateKey: string): string {
  const parts = dateKey.split('-').map(Number);
  if (parts.length !== 3) return dateKey;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  return `${parts[1]}月${parts[2]}日（${WEEKDAYS_HK[d.getDay()]}）`;
}

export function formatFullDateHK(dateKey: string): string {
  const parts = dateKey.split('-').map(Number);
  if (parts.length !== 3) return dateKey;
  return `${parts[0]}年${parts[1]}月${parts[2]}日`;
}

export function formatShortDate(dateKey: string): string {
  const parts = dateKey.split('-').map(Number);
  if (parts.length !== 3) return dateKey;
  return `${parts[1]}/${parts[2]}`;
}

export function formatDateTimeHK(isoString: string): string {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return isoString;
  const m = d.getMonth() + 1;
  const day = d.getDate();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${m}月${day}日 ${hh}:${mm}`;
}

export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d + deltaDays);
  return toLocalDateKey(dt);
}

/**
 * 壓縮藥物照片以便快速離線儲存於 IndexedDB 及 JSON 備份
 */
export function compressImageFile(file: File, maxDim = 480, quality = 0.78): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('讀取圖片失敗'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('圖片格式不支援'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('無法處理圖片'));
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * 播放溫和的食藥提醒提示音（無需外部音檔，完全離線可用）
 */
export function playReminderChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [523.25, 659.25, 783.99]; // C5, E5, G5 柔和三和弦
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = ctx.currentTime + idx * 0.16;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.18, start + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.48);
    });
  } catch {
    // Ignore autoplay restriction errors silently
  }
}

export function getMedDisplayName(med: Medication): string {
  return med.name?.trim() || med.officialName?.trim() || '未命名藥物';
}

/**
 * 匯出 CSV（附帶 UTF-8 BOM 確保 Excel 正常顯示繁體中文）
 */
export function exportHealthCSV(
  bpRecords: BloodPressureRecord[],
  medLogs: MedLog[],
  medications: Medication[]
): void {
  const medMap = new Map(medications.map((m) => [m.id, m]));
  const escape = (val: string | number | undefined) => {
    const s = String(val ?? '');
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const lines: string[] = [];
  lines.push('=== 血壓與脈搏紀錄 ===');
  lines.push(['日期時間', '上壓 (mmHg)', '下壓 (mmHg)', '脈搏 (次/分)', '狀態評估', '量度手臂', '備註'].join(','));
  const sortedBP = [...bpRecords].sort(
    (a, b) => new Date(b.measuredAt).getTime() - new Date(a.measuredAt).getTime()
  );
  for (const r of sortedBP) {
    const status = classifyBP(r.systolic, r.diastolic).label;
    const arm = r.arm === 'left' ? '左手' : r.arm === 'right' ? '右手' : '';
    lines.push(
      [
        escape(formatDateTimeHK(r.measuredAt)),
        r.systolic,
        r.diastolic,
        r.pulse,
        escape(status),
        escape(arm),
        escape(r.note),
      ].join(',')
    );
  }

  lines.push('');
  lines.push('=== 食藥打卡紀錄 ===');
  lines.push(['日期', '預定時間', '次序', '簡易稱呼', '正宗藥名', '劑量', '實際食藥時間', '備註'].join(','));
  const sortedLogs = [...medLogs].sort(
    (a, b) => new Date(b.takenAt).getTime() - new Date(a.takenAt).getTime()
  );
  for (const log of sortedLogs) {
    const med = medMap.get(log.medicationId);
    lines.push(
      [
        escape(log.date),
        escape(log.scheduledTime || '--:--'),
        escape(`第 ${(log.doseIndex ?? 0) + 1} 次`),
        escape(med?.name ?? '已刪除藥物'),
        escape(med?.officialName ?? ''),
        escape(med?.dosage ?? ''),
        escape(formatTimeHHMM(log.takenAt)),
        escape(log.note),
      ].join(',')
    );
  }

  const csvContent = '\uFEFF' + lines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `安心健康簿_紀錄匯出_${toLocalDateKey()}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
