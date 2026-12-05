import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  BellRing,
  CheckSquare,
  Pill,
  WifiOff,
  X,
} from 'lucide-react';
import {
  ActiveTab,
  AppSettings,
  BackupPayload,
  BloodPressureRecord,
  MedLog,
  Medication,
} from './types/health';
import {
  DEFAULT_SETTINGS,
  clearAllData,
  deleteBPRecord,
  deleteMedLog,
  deleteMedication,
  exportBackupJSON,
  importBackupJSON,
  loadAllData,
  restoreSampleData,
  saveBPRecord,
  saveMedLog,
  saveMedication,
  saveSettings,
} from './db/storage';
import {
  generateId,
  getCurrentTimeHHMM,
  getEffectiveDoseSchedule,
  getMedicationStockInfo,
  playReminderChime,
  toLocalDateKey,
} from './utils/healthHelpers';
import { DoseTarget, TodayTab } from './components/TodayTab';
import { TrendsTab } from './components/TrendsTab';
import { SettingsTab } from './components/SettingsTab';
import { BPEntryModal } from './components/BPEntryModal';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export default function App() {
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<ActiveTab>('today');
  const [medications, setMedications] = useState<Medication[]>([]);
  const [medLogs, setMedLogs] = useState<MedLog[]>([]);
  const [bpRecords, setBPRecords] = useState<BloodPressureRecord[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);

  const [showBPModal, setShowBPModal] = useState(false);
  const [editingBP, setEditingBP] = useState<BloodPressureRecord | null>(null);
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [activeReminderBanner, setActiveReminderBanner] = useState<string | null>(null);
  const firedRemindersRef = useRef<Set<string>>(new Set());

  // Load IndexedDB data on startup
  useEffect(() => {
    let mounted = true;
    loadAllData()
      .then((data) => {
        if (!mounted) return;
        setMedications(data.medications);
        setMedLogs(data.medLogs);
        setBPRecords(data.bpRecords);
        setSettings(data.settings);
        if (data.settings.defaultStartTab === 'trends' || data.settings.defaultStartTab === 'today') {
          setActiveTab(data.settings.defaultStartTab);
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Apply root font size class
  useEffect(() => {
    if (settings.fontSize === 'large') {
      document.documentElement.classList.add('font-large');
    } else {
      document.documentElement.classList.remove('font-large');
    }
  }, [settings.fontSize]);

  // Track online/offline & PWA install prompt
  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    const handleInstallPrompt = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('beforeinstallprompt', handleInstallPrompt);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('beforeinstallprompt', handleInstallPrompt);
    };
  }, []);

  // Periodic in-app & Notification reminder check (every 30 seconds)
  useEffect(() => {
    if (!settings.remindersEnabled) return;

    const checkReminders = () => {
      const now = new Date();
      const today = toLocalDateKey(now);
      const currentHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(
        now.getMinutes()
      ).padStart(2, '0')}`;

      const nowMin = now.getHours() * 60 + now.getMinutes();
      const beforeMins = settings.remindBeforeMinutes ?? 30;
      const remindExact = settings.remindAtExactTime ?? true;

      const todayLogs = medLogs.filter((l) => l.date === today);
      const priorLogs = medLogs.filter((l) => l.date < today);
      const advanceDue: Array<{ med: Medication; targetTime: string }> = [];
      const exactDue: Array<{ med: Medication; targetTime: string }> = [];

      for (const med of medications) {
        if (!med.active) continue;
        const stockInfo = getMedicationStockInfo(med, medLogs);
        if (stockInfo && stockInfo.status === 'empty') continue;

        const effectiveSchedule = getEffectiveDoseSchedule(
          med,
          todayLogs,
          today,
          stockInfo,
          priorLogs
        );
        for (const slot of effectiveSchedule) {
          if (slot.log || slot.isNextDay) continue;

          // 1. Advance reminder (e.g. 30 minutes before 02:30 -> fires at 02:00)
          if (beforeMins > 0 && slot.effectiveMinutes - beforeMins === nowMin) {
            advanceDue.push({ med, targetTime: slot.effectiveTime });
          }

          // 2. Exact-time reminder (fires at 02:30)
          if (remindExact && slot.effectiveMinutes === nowMin) {
            exactDue.push({ med, targetTime: slot.effectiveTime });
          }
        }
      }

      if (advanceDue.length > 0) {
        const key = `${today}__advance_${beforeMins}__${currentHHMM}`;
        if (!firedRemindersRef.current.has(key)) {
          firedRemindersRef.current.add(key);
          const medNames = Array.from(new Set(advanceDue.map((d) => d.med.name))).join('、');
          const targetTime = advanceDue[0].targetTime;
          const msg = `仲有 ${beforeMins} 分鐘就夠鐘食藥（${targetTime}）！記得準備：${medNames}`;
          setActiveReminderBanner(msg);
          if (settings.soundEnabled) playReminderChime();
          if ('Notification' in window && Notification.permission === 'granted') {
            try {
              new Notification(`安心健康簿 · 提早 ${beforeMins} 分鐘提醒`, {
                body: msg,
                icon: './icons/icon-192.png',
              });
            } catch {
              // ignore
            }
          }
        }
      }

      if (exactDue.length > 0) {
        const key = `${today}__exact__${currentHHMM}`;
        if (!firedRemindersRef.current.has(key)) {
          firedRemindersRef.current.add(key);
          const medNames = Array.from(new Set(exactDue.map((d) => d.med.name))).join('、');
          const msg = `夠鐘食藥喇（${currentHHMM}）！記得食：${medNames}`;
          setActiveReminderBanner(msg);
          if (settings.soundEnabled) playReminderChime();
          if ('Notification' in window && Notification.permission === 'granted') {
            try {
              new Notification(`安心健康簿 · ${currentHHMM} 夠鐘食藥`, {
                body: msg,
                icon: './icons/icon-192.png',
              });
            } catch {
              // ignore
            }
          }
        }
      }
    };

    checkReminders();
    const timer = window.setInterval(checkReminders, 30000);
    return () => window.clearInterval(timer);
  }, [settings, medications, medLogs]);

  // Handlers
  const handleToggleMedLog = async (
    medId: string,
    doseIndex: number,
    scheduledTime: string,
    dateKey: string,
    customTimeHHMM?: string
  ) => {
    const existing = medLogs.find(
      (l) => l.medicationId === medId && l.doseIndex === doseIndex && l.date === dateKey
    );
    if (existing && !customTimeHHMM) {
      await deleteMedLog(existing.id);
      setMedLogs((prev) => prev.filter((l) => l.id !== existing.id));
    } else {
      const takenAt = customTimeHHMM
        ? `${dateKey}T${customTimeHHMM}:00`
        : dateKey === toLocalDateKey()
          ? new Date().toISOString()
          : `${dateKey}T${getCurrentTimeHHMM()}:00`;
      const newLog: MedLog = {
        id: existing?.id ?? generateId('log'),
        medicationId: medId,
        doseIndex,
        scheduledTime,
        date: dateKey,
        takenAt,
      };
      await saveMedLog(newLog);
      setMedLogs((prev) => [...prev.filter((l) => l.id !== newLog.id), newLog]);
    }
  };

  const handleCheckInTimeGroup = async (doses: DoseTarget[], dateKey: string) => {
    const created: MedLog[] = [];
    for (const d of doses) {
      const takenAt =
        dateKey === toLocalDateKey()
          ? new Date().toISOString()
          : `${dateKey}T${getCurrentTimeHHMM()}:00`;
      const log: MedLog = {
        id: generateId('log'),
        medicationId: d.medicationId,
        doseIndex: d.doseIndex,
        scheduledTime: d.scheduledTime,
        date: dateKey,
        takenAt,
      };
      await saveMedLog(log);
      created.push(log);
    }
    setMedLogs((prev) => [...prev, ...created]);
  };

  const handleUpdateMedLogTime = async (log: MedLog, newTimeHHMM: string) => {
    const updated: MedLog = {
      ...log,
      takenAt: `${log.date}T${newTimeHHMM}:00`,
    };
    await saveMedLog(updated);
    setMedLogs((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
  };

  const handleSaveBP = async (record: BloodPressureRecord) => {
    await saveBPRecord(record);
    setBPRecords((prev) => {
      const exists = prev.some((r) => r.id === record.id);
      return exists ? prev.map((r) => (r.id === record.id ? record : r)) : [record, ...prev];
    });
    setShowBPModal(false);
    setEditingBP(null);
  };

  const handleDeleteBP = async (id: string) => {
    await deleteBPRecord(id);
    setBPRecords((prev) => prev.filter((r) => r.id !== id));
  };

  const handleSaveMedication = async (med: Medication) => {
    await saveMedication(med);
    setMedications((prev) => {
      const exists = prev.some((m) => m.id === med.id);
      return exists ? prev.map((m) => (m.id === med.id ? med : m)) : [...prev, med];
    });
  };

  const handleDeleteMedication = async (id: string) => {
    await deleteMedication(id);
    setMedications((prev) => prev.filter((m) => m.id !== id));
  };

  const handleUpdateSettings = async (next: AppSettings) => {
    setSettings(next);
    await saveSettings(next);
  };

  const handleImportJSON = async (payload: BackupPayload) => {
    await importBackupJSON(payload);
    const fresh = await loadAllData();
    setMedications(fresh.medications);
    setMedLogs(fresh.medLogs);
    setBPRecords(fresh.bpRecords);
    setSettings(fresh.settings);
  };

  const handleRestoreSample = async () => {
    const seeded = await restoreSampleData();
    setMedications(seeded.medications);
    setMedLogs(seeded.medLogs);
    setBPRecords(seeded.bpRecords);
  };

  const handleClearAll = async () => {
    await clearAllData();
    setMedications([]);
    setMedLogs([]);
    setBPRecords([]);
  };

  const handlePromptInstallPWA = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  };

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="text-center space-y-3">
          <div className="mx-auto h-14 w-14 animate-pulse rounded-2xl bg-teal-700" />
          <p className="text-lg font-bold text-slate-700">正在載入安心健康簿...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-24">
      {/* Top Header */}
      <header className="no-print sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2.5">
            <img
              src="./icons/icon-192.png"
              alt="食藥與血壓紀錄"
              className="h-10 w-10 rounded-xl shadow-xs shrink-0"
            />
            <div>
              <h1 className="text-lg font-extrabold leading-tight text-slate-900">
                食藥與血壓紀錄
              </h1>
              {settings.userName && (
                <p className="text-xs font-semibold text-slate-500">{settings.userName}</p>
              )}
            </div>
          </div>

          {isOffline && (
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-3 py-1 text-xs font-bold text-slate-700">
              <WifiOff className="w-3.5 h-3.5" />
              離線模式
            </span>
          )}
        </div>
      </header>

      {/* Active In-App Reminder Banner */}
      {activeReminderBanner && (
        <div className="no-print mx-auto max-w-2xl px-4 pt-3">
          <div className="flex items-start gap-3 rounded-2xl border-2 border-amber-500 bg-amber-100 p-4 shadow-md">
            <BellRing className="w-7 h-7 shrink-0 text-amber-800 mt-0.5" />
            <p className="flex-1 font-bold text-amber-950">{activeReminderBanner}</p>
            <button
              type="button"
              onClick={() => setActiveReminderBanner(null)}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-200 text-amber-950"
              aria-label="關閉提醒"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="mx-auto max-w-2xl px-4 pt-4">
        {activeTab === 'today' && (
          <TodayTab
            medications={medications}
            medLogs={medLogs}
            onToggleMedLog={handleToggleMedLog}
            onCheckInTimeGroup={handleCheckInTimeGroup}
            onUpdateMedLogTime={handleUpdateMedLogTime}
            onSaveMedication={handleSaveMedication}
          />
        )}

        {activeTab === 'trends' && (
          <TrendsTab
            bpRecords={bpRecords}
            medications={medications}
            medLogs={medLogs}
            settings={settings}
            onAddBP={() => {
              setEditingBP(null);
              setShowBPModal(true);
            }}
            onEditBP={(rec) => {
              setEditingBP(rec);
              setShowBPModal(true);
            }}
            onDeleteBP={handleDeleteBP}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsTab
            medications={medications}
            medLogs={medLogs}
            settings={settings}
            canInstallPWA={Boolean(installPrompt)}
            onPromptInstallPWA={handlePromptInstallPWA}
            onSaveMedication={handleSaveMedication}
            onDeleteMedication={handleDeleteMedication}
            onUpdateSettings={handleUpdateSettings}
            onExportJSON={exportBackupJSON}
            onImportJSON={handleImportJSON}
            onRestoreSample={handleRestoreSample}
            onClearAll={handleClearAll}
          />
        )}
      </main>

      {/* Fixed Minimalist 3-Tab Bottom Navigation Bar */}
      <nav
        className="no-print fixed bottom-0 left-0 right-0 z-40 border-t-2 border-slate-200 bg-white pb-safe shadow-[0_-4px_16px_rgba(15,23,42,0.06)]"
        aria-label="主導航欄"
      >
        <div className="mx-auto grid max-w-2xl grid-cols-3 gap-1 px-2 pt-2">
          <button
            type="button"
            onClick={() => setActiveTab('today')}
            className={`flex flex-col items-center justify-center rounded-2xl py-2 transition ${
              activeTab === 'today'
                ? 'bg-teal-50 text-teal-800'
                : 'text-slate-500 hover:text-slate-800'
            }`}
            aria-current={activeTab === 'today' ? 'page' : undefined}
          >
            <CheckSquare
              className={`w-7 h-7 ${activeTab === 'today' ? 'stroke-[2.5]' : 'stroke-2'}`}
            />
            <span className="mt-1 text-sm font-extrabold">食藥紀錄</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('trends')}
            className={`flex flex-col items-center justify-center rounded-2xl py-2 transition ${
              activeTab === 'trends'
                ? 'bg-teal-50 text-teal-800'
                : 'text-slate-500 hover:text-slate-800'
            }`}
            aria-current={activeTab === 'trends' ? 'page' : undefined}
          >
            <Activity
              className={`w-7 h-7 ${activeTab === 'trends' ? 'stroke-[2.5]' : 'stroke-2'}`}
            />
            <span className="mt-1 text-sm font-extrabold">血壓紀錄</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className={`flex flex-col items-center justify-center rounded-2xl py-2 transition ${
              activeTab === 'settings'
                ? 'bg-teal-50 text-teal-800'
                : 'text-slate-500 hover:text-slate-800'
            }`}
            aria-current={activeTab === 'settings' ? 'page' : undefined}
          >
            <Pill
              className={`w-7 h-7 ${activeTab === 'settings' ? 'stroke-[2.5]' : 'stroke-2'}`}
            />
            <span className="mt-1 text-sm font-extrabold">系統/藥物設定</span>
          </button>
        </div>
      </nav>

      {/* Blood Pressure Entry Modal */}
      {showBPModal && (
        <BPEntryModal
          initialRecord={editingBP}
          onSave={handleSaveBP}
          onClose={() => {
            setShowBPModal(false);
            setEditingBP(null);
          }}
        />
      )}
    </div>
  );
}
