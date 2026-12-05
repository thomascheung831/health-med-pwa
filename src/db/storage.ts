import {
  AppSettings,
  BackupPayload,
  BloodPressureRecord,
  MedLog,
  Medication,
} from '../types/health';
import {
  calculateDoseTimes,
  generateId,
  getDefaultIntervalHours,
  shiftDateKey,
  toLocalDateKey,
} from '../utils/healthHelpers';

const DB_NAME = 'health_med_pwa_db';
const DB_VERSION = 1;

const STORE_MEDS = 'medications';
const STORE_LOGS = 'medLogs';
const STORE_BP = 'bpRecords';
const STORE_META = 'meta';

export const DEFAULT_SETTINGS: AppSettings = {
  fontSize: 'normal',
  remindersEnabled: false,
  remindBeforeMinutes: 30,
  remindAtExactTime: true,
  soundEnabled: true,
  userName: '',
  seeded: false,
};

const LEGACY_SLOT_TIME: Record<string, string> = {
  morning_before: '07:30',
  morning_after: '08:30',
  noon_after: '13:00',
  evening_after: '19:30',
  bedtime: '22:00',
};

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB not supported'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_MEDS)) {
        db.createObjectStore(STORE_MEDS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_LOGS)) {
        const logStore = db.createObjectStore(STORE_LOGS, { keyPath: 'id' });
        logStore.createIndex('date', 'date', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_BP)) {
        db.createObjectStore(STORE_BP, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getAllFromStore<T>(storeName: string): Promise<T[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result as T[]);
    req.onerror = () => reject(req.error);
  });
}

async function putInStore<T>(storeName: string, value: T): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function deleteFromStore(storeName: string, key: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function clearStore(storeName: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * 將舊版以餐前/餐後時段儲存的藥物資料平滑轉換為「首次服用時間 + 每日次數」格式
 */
function normalizeMedication(raw: Medication & { slots?: string[]; slotTimes?: Record<string, string> }): Medication {
  if (Array.isArray(raw.doseTimes) && raw.doseTimes.length > 0 && raw.firstDoseTime) {
    return {
      ...raw,
      timesPerDay: raw.timesPerDay || raw.doseTimes.length,
      intervalHours: raw.intervalHours || getDefaultIntervalHours(raw.doseTimes.length),
    };
  }
  const legacySlots = Array.isArray(raw.slots) && raw.slots.length > 0 ? raw.slots : ['morning_after'];
  const times = legacySlots
    .map((s) => raw.slotTimes?.[s] || LEGACY_SLOT_TIME[s] || '08:00')
    .sort();
  const timesPerDay = times.length;
  return {
    id: raw.id,
    name: raw.name,
    dosage: raw.dosage,
    timesPerDay,
    firstDoseTime: times[0] || '08:00',
    intervalHours: getDefaultIntervalHours(timesPerDay),
    doseTimes: times,
    photoDataUrl: raw.photoDataUrl,
    notes: raw.notes,
    active: raw.active ?? true,
    createdAt: raw.createdAt || new Date().toISOString(),
  };
}

function normalizeMedLog(
  raw: MedLog & { slot?: string },
  medMap: Map<string, Medication>
): MedLog {
  if (typeof raw.doseIndex === 'number' && raw.scheduledTime) {
    return raw;
  }
  const med = medMap.get(raw.medicationId);
  const fallbackTime = (raw.slot && LEGACY_SLOT_TIME[raw.slot]) || med?.doseTimes?.[0] || '08:00';
  const matchedIdx = med ? med.doseTimes.indexOf(fallbackTime) : 0;
  return {
    id: raw.id,
    medicationId: raw.medicationId,
    doseIndex: matchedIdx >= 0 ? matchedIdx : 0,
    scheduledTime: fallbackTime,
    date: raw.date,
    takenAt: raw.takenAt,
    note: raw.note,
  };
}

export async function getSettings(): Promise<AppSettings> {
  try {
    const db = await openDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_META, 'readonly');
      const req = tx.objectStore(STORE_META).get('settings');
      req.onsuccess = () => {
        if (req.result?.value) {
          resolve({
            ...DEFAULT_SETTINGS,
            ...req.result.value,
          });
        } else {
          resolve({ ...DEFAULT_SETTINGS });
        }
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  await putInStore(STORE_META, { key: 'settings', value: settings });
}

export async function getAllMedications(): Promise<Medication[]> {
  const raw = await getAllFromStore<Medication>(STORE_MEDS);
  return raw.map((m) => normalizeMedication(m));
}

export async function saveMedication(med: Medication): Promise<void> {
  await putInStore(STORE_MEDS, med);
}

export async function deleteMedication(id: string): Promise<void> {
  await deleteFromStore(STORE_MEDS, id);
}

export async function getAllMedLogs(): Promise<MedLog[]> {
  return getAllFromStore<MedLog>(STORE_LOGS);
}

export async function saveMedLog(log: MedLog): Promise<void> {
  await putInStore(STORE_LOGS, log);
}

export async function deleteMedLog(id: string): Promise<void> {
  await deleteFromStore(STORE_LOGS, id);
}

export async function getAllBPRecords(): Promise<BloodPressureRecord[]> {
  return getAllFromStore<BloodPressureRecord>(STORE_BP);
}

export async function saveBPRecord(record: BloodPressureRecord): Promise<void> {
  await putInStore(STORE_BP, record);
}

export async function deleteBPRecord(id: string): Promise<void> {
  await deleteFromStore(STORE_BP, id);
}

export async function loadAllData(): Promise<{
  medications: Medication[];
  medLogs: MedLog[];
  bpRecords: BloodPressureRecord[];
  settings: AppSettings;
}> {
  const [settings, medications, rawLogs, bpRecords] = await Promise.all([
    getSettings(),
    getAllMedications(),
    getAllMedLogs(),
    getAllBPRecords(),
  ]);

  const medMap = new Map(medications.map((m) => [m.id, m]));
  const medLogs = rawLogs.map((l) => normalizeMedLog(l, medMap));

  return { medications, medLogs, bpRecords, settings };
}

export async function clearAllData(): Promise<void> {
  await clearStore(STORE_MEDS);
  await clearStore(STORE_LOGS);
  await clearStore(STORE_BP);
  const current = await getSettings();
  await saveSettings({ ...current, seeded: true });
}

export async function restoreSampleData(): Promise<{
  medications: Medication[];
  medLogs: MedLog[];
  bpRecords: BloodPressureRecord[];
}> {
  await clearStore(STORE_MEDS);
  await clearStore(STORE_LOGS);
  await clearStore(STORE_BP);
  const seeded = buildSampleData();
  for (const m of seeded.medications) await saveMedication(m);
  for (const l of seeded.medLogs) await saveMedLog(l);
  for (const b of seeded.bpRecords) await saveBPRecord(b);
  const current = await getSettings();
  await saveSettings({ ...current, seeded: true });
  return seeded;
}

export async function exportBackupJSON(): Promise<BackupPayload> {
  const [medications, rawLogs, bpRecords, settings] = await Promise.all([
    getAllMedications(),
    getAllMedLogs(),
    getAllBPRecords(),
    getSettings(),
  ]);
  const medMap = new Map(medications.map((m) => [m.id, m]));
  const medLogs = rawLogs.map((l) => normalizeMedLog(l, medMap));
  return {
    version: 2,
    exportedAt: new Date().toISOString(),
    medications,
    medLogs,
    bpRecords,
    settings,
  };
}

export async function importBackupJSON(payload: BackupPayload): Promise<void> {
  if (
    !payload ||
    !Array.isArray(payload.medications) ||
    !Array.isArray(payload.medLogs) ||
    !Array.isArray(payload.bpRecords)
  ) {
    throw new Error('備份檔案格式不正確，請確認係由「安心健康簿」匯出嘅 JSON 檔案。');
  }
  await clearStore(STORE_MEDS);
  await clearStore(STORE_LOGS);
  await clearStore(STORE_BP);

  const normalizedMeds = payload.medications.map((m) => normalizeMedication(m));
  const medMap = new Map(normalizedMeds.map((m) => [m.id, m]));
  for (const m of normalizedMeds) await saveMedication(m);
  for (const l of payload.medLogs) await saveMedLog(normalizeMedLog(l, medMap));
  for (const b of payload.bpRecords) await saveBPRecord(b);
  if (payload.settings) {
    await saveSettings({ ...DEFAULT_SETTINGS, ...payload.settings, seeded: true });
  }
}

function buildSampleData(): {
  medications: Medication[];
  medLogs: MedLog[];
  bpRecords: BloodPressureRecord[];
} {
  const now = new Date();
  const today = toLocalDateKey(now);

  const med1: Medication = {
    id: generateId('med'),
    name: '降血壓藥（脈優 Amlodipine）',
    dosage: '1 粒（5mg）',
    timesPerDay: 1,
    firstDoseTime: '08:00',
    intervalHours: 24,
    doseTimes: calculateDoseTimes('08:00', 1, 24),
    notes: '白色八角形藥丸，每日 1 次',
    active: true,
    createdAt: new Date(now.getTime() - 14 * 86400000).toISOString(),
  };

  const med2: Medication = {
    id: generateId('med'),
    name: '糖尿藥（甲福明 Metformin）',
    dosage: '1 粒（500mg）',
    timesPerDay: 2,
    firstDoseTime: '08:00',
    intervalHours: 12,
    doseTimes: calculateDoseTimes('08:00', 2, 12),
    notes: '每日 2 次（每 12 小時），飯後溫水吞服',
    active: true,
    createdAt: new Date(now.getTime() - 14 * 86400000).toISOString(),
  };

  const med3: Medication = {
    id: generateId('med'),
    name: '胃藥 / 止咳藥（示範一日三次）',
    dosage: '1 粒',
    timesPerDay: 3,
    firstDoseTime: '08:00',
    intervalHours: 6,
    doseTimes: calculateDoseTimes('08:00', 3, 6),
    notes: '每日 3 次（每 6 小時：08:00、14:00、20:00）',
    active: true,
    createdAt: new Date(now.getTime() - 14 * 86400000).toISOString(),
  };

  const medications = [med1, med2, med3];

  const medLogs: MedLog[] = [];
  for (let offset = 6; offset >= 1; offset--) {
    const dKey = shiftDateKey(today, -offset);
    medLogs.push({
      id: generateId('log'),
      medicationId: med1.id,
      doseIndex: 0,
      scheduledTime: '08:00',
      date: dKey,
      takenAt: `${dKey}T08:05:00`,
    });
    medLogs.push({
      id: generateId('log'),
      medicationId: med2.id,
      doseIndex: 0,
      scheduledTime: '08:00',
      date: dKey,
      takenAt: `${dKey}T08:05:00`,
    });
    medLogs.push({
      id: generateId('log'),
      medicationId: med2.id,
      doseIndex: 1,
      scheduledTime: '20:00',
      date: dKey,
      takenAt: `${dKey}T20:10:00`,
    });
    medLogs.push({
      id: generateId('log'),
      medicationId: med3.id,
      doseIndex: 0,
      scheduledTime: '08:00',
      date: dKey,
      takenAt: `${dKey}T08:05:00`,
    });
    if (offset !== 3) {
      medLogs.push({
        id: generateId('log'),
        medicationId: med3.id,
        doseIndex: 1,
        scheduledTime: '14:00',
        date: dKey,
        takenAt: `${dKey}T14:12:00`,
      });
    }
    medLogs.push({
      id: generateId('log'),
      medicationId: med3.id,
      doseIndex: 2,
      scheduledTime: '20:00',
      date: dKey,
      takenAt: `${dKey}T20:10:00`,
    });
  }

  const sampleBPValues: Array<[number, number, number, string, string]> = [
    [136, 84, 72, '08:20', '起身後量度'],
    [128, 79, 68, '20:15', '晚飯後休息'],
    [144, 91, 76, '08:30', '昨晚瞓得麻麻'],
    [132, 82, 70, '08:15', ''],
    [124, 78, 69, '19:50', '散步後休息15分鐘'],
    [118, 76, 66, '08:25', '狀態幾好'],
    [126, 80, 71, '08:10', ''],
    [119, 75, 67, '08:30', '今日精神唔錯'],
  ];

  const bpRecords: BloodPressureRecord[] = sampleBPValues.map(([sys, dia, pulse, time, note], idx) => {
    const daysAgo = sampleBPValues.length - 1 - idx;
    const dKey = shiftDateKey(today, -daysAgo);
    return {
      id: generateId('bp'),
      systolic: sys,
      diastolic: dia,
      pulse,
      measuredAt: `${dKey}T${time}:00`,
      arm: 'left',
      note,
    };
  });

  return { medications, medLogs, bpRecords };
}
