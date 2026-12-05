import {
  AppSettings,
  BackupPayload,
  BloodPressureRecord,
  MedLog,
  Medication,
  TIME_SLOTS,
  TimeSlotId,
} from '../types/health';
import { generateId, shiftDateKey, toLocalDateKey } from '../utils/healthHelpers';

const DB_NAME = 'health_med_pwa_db';
const DB_VERSION = 1;

const STORE_MEDS = 'medications';
const STORE_LOGS = 'medLogs';
const STORE_BP = 'bpRecords';
const STORE_META = 'meta';

export const DEFAULT_SETTINGS: AppSettings = {
  fontSize: 'normal',
  remindersEnabled: false,
  soundEnabled: true,
  userName: '',
  slotReminderTimes: TIME_SLOTS.reduce(
    (acc, slot) => {
      acc[slot.id] = slot.defaultTime;
      return acc;
    },
    {} as Record<TimeSlotId, string>
  ),
  seeded: false,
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
            slotReminderTimes: {
              ...DEFAULT_SETTINGS.slotReminderTimes,
              ...(req.result.value.slotReminderTimes ?? {}),
            },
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
  return getAllFromStore<Medication>(STORE_MEDS);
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
  let settings = await getSettings();
  let medications = await getAllMedications();
  let medLogs = await getAllMedLogs();
  let bpRecords = await getAllBPRecords();

  // First-time seed with realistic Hong Kong elderly sample data
  if (!settings.seeded && medications.length === 0 && bpRecords.length === 0) {
    const seeded = buildSampleData();
    for (const m of seeded.medications) await saveMedication(m);
    for (const l of seeded.medLogs) await saveMedLog(l);
    for (const b of seeded.bpRecords) await saveBPRecord(b);
    settings = { ...settings, seeded: true };
    await saveSettings(settings);
    medications = seeded.medications;
    medLogs = seeded.medLogs;
    bpRecords = seeded.bpRecords;
  }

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
  const [medications, medLogs, bpRecords, settings] = await Promise.all([
    getAllMedications(),
    getAllMedLogs(),
    getAllBPRecords(),
    getSettings(),
  ]);
  return {
    version: 1,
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
  for (const m of payload.medications) await saveMedication(m);
  for (const l of payload.medLogs) await saveMedLog(l);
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
    slots: ['morning_after'],
    notes: '白色八角形藥丸，早餐後溫水吞服',
    active: true,
    createdAt: new Date(now.getTime() - 14 * 86400000).toISOString(),
  };

  const med2: Medication = {
    id: generateId('med'),
    name: '糖尿藥（甲福明 Metformin）',
    dosage: '1 粒（500mg）',
    slots: ['morning_after', 'evening_after'],
    notes: '必須隨餐或飯後服用，減少胃部不適',
    active: true,
    createdAt: new Date(now.getTime() - 14 * 86400000).toISOString(),
  };

  const med3: Medication = {
    id: generateId('med'),
    name: '降膽固醇藥（他汀類）',
    dosage: '1 粒（20mg）',
    slots: ['bedtime'],
    notes: '睡前服用效果最佳，避免食西柚',
    active: true,
    createdAt: new Date(now.getTime() - 14 * 86400000).toISOString(),
  };

  const medications = [med1, med2, med3];

  const medLogs: MedLog[] = [];
  // Seed past 6 days of logs
  for (let offset = 6; offset >= 1; offset--) {
    const dKey = shiftDateKey(today, -offset);
    medLogs.push({
      id: generateId('log'),
      medicationId: med1.id,
      slot: 'morning_after',
      date: dKey,
      takenAt: `${dKey}T08:35:00`,
    });
    medLogs.push({
      id: generateId('log'),
      medicationId: med2.id,
      slot: 'morning_after',
      date: dKey,
      takenAt: `${dKey}T08:35:00`,
    });
    if (offset !== 3) {
      medLogs.push({
        id: generateId('log'),
        medicationId: med2.id,
        slot: 'evening_after',
        date: dKey,
        takenAt: `${dKey}T19:40:00`,
      });
    }
    medLogs.push({
      id: generateId('log'),
      medicationId: med3.id,
      slot: 'bedtime',
      date: dKey,
      takenAt: `${dKey}T22:10:00`,
    });
  }

  // Seed today's morning check-in as already taken so user sees both 已食 & 未食
  medLogs.push({
    id: generateId('log'),
    medicationId: med1.id,
    slot: 'morning_after',
    date: today,
    takenAt: `${today}T08:32:00`,
  });
  medLogs.push({
    id: generateId('log'),
    medicationId: med2.id,
    slot: 'morning_after',
    date: today,
    takenAt: `${today}T08:32:00`,
  });

  // Seed realistic 10-day BP records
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
