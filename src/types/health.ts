export interface Medication {
  id: string;
  /** 簡易稱呼（長輩易認，例如：血壓藥、胃藥、白色細粒） */
  name: string;
  /** 正宗藥名／學名（選填，覆診俾醫生睇，例如：Amlodipine 5mg） */
  officialName?: string;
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
  /** 藥丸相片（用於打卡時辨認藥丸外形顏色） */
  photoDataUrl?: string;
  /** 藥物標籤／藥袋相片（用於留底查閱及自動辨識食藥指示） */
  labelPhotoDataUrl?: string;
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
  /** 每次打開 App 預設顯示嘅頁面：today（食藥紀錄）或 trends（血壓紀錄） */
  defaultStartTab?: 'today' | 'trends';
  remindersEnabled: boolean;
  /** 食藥時間前多少分鐘提早提醒（0 表示不提早，例如 10 / 15 / 30 / 60） */
  remindBeforeMinutes?: number;
  /** 夠鐘食藥當刻是否再提醒一次（預設 true） */
  remindAtExactTime?: boolean;
  soundEnabled: boolean;
  userName: string;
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
