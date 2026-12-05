export interface Medication {
  id: string;
  name: string;
  dosage: string;
  /** 每次服用數量（數值，用於計算總存量，例如 0.5、1、1.5、2） */
  quantityPerDose?: number;
  /** 此藥物總存量（選填，例如 30 粒） */
  totalQuantity?: number;
  /** 最後設定／補充存量嘅時間 (ISO) */
  stockUpdatedAt?: string;
  /** 首次登記日期 (YYYY-MM-DD)，此日期之前不顯示食藥紀錄 */
  startDate?: string;
  /** 每日服用次數 (1 ~ 6) */
  timesPerDay: number;
  /** 首次服用時間 (HH:mm，例如 "08:00") */
  firstDoseTime: string;
  /** 每次相隔小時數 (例如 4、6、8、12) */
  intervalHours: number;
  /** 根據首次服用時間與每日次數計算（並可微調）嘅每次服用時間列表 */
  doseTimes: string[];
  photoDataUrl?: string;
  notes?: string;
  active: boolean;
  discontinuedAt?: string;
  createdAt: string;
}

export interface MedLog {
  id: string;
  medicationId: string;
  /** 對應 medication.doseTimes 嘅第幾次 (0-based) */
  doseIndex: number;
  /** 該次原本預定嘅服用時間 (HH:mm) */
  scheduledTime: string;
  /** Local date string YYYY-MM-DD */
  date: string;
  /** ISO datetime string of actual consumption time */
  takenAt: string;
  note?: string;
}

export interface BloodPressureRecord {
  id: string;
  /** 上壓 (收縮壓 mmHg) */
  systolic: number;
  /** 下壓 (舒張壓 mmHg) */
  diastolic: number;
  /** 脈搏 (心率 bpm) */
  pulse: number;
  /** ISO datetime string */
  measuredAt: string;
  arm?: 'left' | 'right';
  note?: string;
}

export interface AppSettings {
  fontSize: 'normal' | 'large';
  remindersEnabled: boolean;
  soundEnabled: boolean;
  userName: string;
  /** 選填：用家自備嘅 Gemini API Key，只存於本機 IndexedDB，用於 AI 讀取藥袋標籤 */
  geminiApiKey?: string;
  seeded: boolean;
}

export interface BackupPayload {
  version: number;
  exportedAt: string;
  medications: Medication[];
  medLogs: MedLog[];
  bpRecords: BloodPressureRecord[];
  settings: AppSettings;
}

export type ActiveTab = 'today' | 'trends' | 'settings';
