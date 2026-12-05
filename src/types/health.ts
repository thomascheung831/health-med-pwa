export type TimeSlotId =
  | 'morning_before'
  | 'morning_after'
  | 'noon_after'
  | 'evening_after'
  | 'bedtime';

export interface TimeSlotMeta {
  id: TimeSlotId;
  label: string;
  shortLabel: string;
  defaultTime: string;
  icon: 'sunrise' | 'sun' | 'utensils' | 'sunset' | 'moon';
  badgeBg: string;
  badgeText: string;
  borderAccent: string;
}

export const TIME_SLOTS: TimeSlotMeta[] = [
  {
    id: 'morning_before',
    label: '早餐前',
    shortLabel: '早飯前',
    defaultTime: '07:30',
    icon: 'sunrise',
    badgeBg: 'bg-amber-100',
    badgeText: 'text-amber-900',
    borderAccent: 'border-amber-300',
  },
  {
    id: 'morning_after',
    label: '早餐後',
    shortLabel: '早飯後',
    defaultTime: '08:30',
    icon: 'sun',
    badgeBg: 'bg-orange-100',
    badgeText: 'text-orange-900',
    borderAccent: 'border-orange-300',
  },
  {
    id: 'noon_after',
    label: '午餐後',
    shortLabel: '午飯後',
    defaultTime: '13:00',
    icon: 'utensils',
    badgeBg: 'bg-teal-100',
    badgeText: 'text-teal-900',
    borderAccent: 'border-teal-300',
  },
  {
    id: 'evening_after',
    label: '晚餐後',
    shortLabel: '晚飯後',
    defaultTime: '19:30',
    icon: 'sunset',
    badgeBg: 'bg-indigo-100',
    badgeText: 'text-indigo-900',
    borderAccent: 'border-indigo-300',
  },
  {
    id: 'bedtime',
    label: '睡前',
    shortLabel: '睡前',
    defaultTime: '22:00',
    icon: 'moon',
    badgeBg: 'bg-purple-100',
    badgeText: 'text-purple-900',
    borderAccent: 'border-purple-300',
  },
];

export const TIME_SLOT_MAP: Record<TimeSlotId, TimeSlotMeta> = TIME_SLOTS.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<TimeSlotId, TimeSlotMeta>
);

export interface Medication {
  id: string;
  name: string;
  dosage: string;
  slots: TimeSlotId[];
  /** 每隻藥喺各時段嘅專屬食藥時間 (HH:mm) */
  slotTimes?: Partial<Record<TimeSlotId, string>>;
  photoDataUrl?: string;
  notes?: string;
  active: boolean;
  createdAt: string;
}

export interface MedLog {
  id: string;
  medicationId: string;
  slot: TimeSlotId;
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
  slotReminderTimes: Record<TimeSlotId, string>;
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
