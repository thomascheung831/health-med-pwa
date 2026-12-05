import React, { useMemo, useRef, useState } from 'react';
import {
  Bell,
  Clock,
  Download,
  Eye,
  EyeOff,
  Pencil,
  Pill,
  Plus,
  RefreshCw,
  Smartphone,
  Sparkles,
  Trash2,
  Type,
  Upload,
  Volume2,
} from 'lucide-react';
import {
  AIProviderType,
  AppSettings,
  BackupPayload,
  MedLog,
  Medication,
} from '../types/health';
import {
  formatDateHK,
  getMedicationStockInfo,
  playReminderChime,
  toLocalDateKey,
} from '../utils/healthHelpers';
import { MedicationFormModal } from './MedicationFormModal';

interface SettingsTabProps {
  medications: Medication[];
  medLogs: MedLog[];
  settings: AppSettings;
  canInstallPWA: boolean;
  onPromptInstallPWA: () => void;
  onSaveMedication: (med: Medication) => void;
  onDeleteMedication: (id: string) => void;
  onUpdateSettings: (next: AppSettings) => void;
  onExportJSON: () => Promise<BackupPayload>;
  onImportJSON: (payload: BackupPayload) => Promise<void>;
  onRestoreSample: () => Promise<void>;
  onClearAll: () => Promise<void>;
}

export function SettingsTab({
  medications,
  medLogs,
  settings,
  canInstallPWA,
  onPromptInstallPWA,
  onSaveMedication,
  onDeleteMedication,
  onUpdateSettings,
  onExportJSON,
  onImportJSON,
  onRestoreSample,
  onClearAll,
}: SettingsTabProps) {
  const [editingMed, setEditingMed] = useState<Medication | null>(null);
  const [showMedForm, setShowMedForm] = useState(false);
  const [showApiKey, setShowApiKey] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const importInputRef = useRef<HTMLInputElement>(null);

  const showToast = (msg: string) => {
    setStatusMessage(msg);
    window.setTimeout(() => setStatusMessage(''), 4000);
  };

  // Auto-derived reminder schedule summary from all active medications
  const reminderSummary = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const med of medications.filter((m) => m.active)) {
      for (const t of med.doseTimes) {
        const list = map.get(t) ?? [];
        list.push(med.name);
        map.set(t, list);
      }
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [medications]);

  const handleToggleReminders = async () => {
    const nextEnabled = !settings.remindersEnabled;
    if (nextEnabled && 'Notification' in window) {
      if (Notification.permission === 'default') {
        try {
          const perm = await Notification.requestPermission();
          if (perm !== 'granted') {
            showToast('未能取得系統通知權限，仍會在開啟 App 時顯示畫面及聲音提醒。');
          }
        } catch {
          // ignore
        }
      }
    }
    onUpdateSettings({ ...settings, remindersEnabled: nextEnabled });
    showToast(nextEnabled ? '已開啟食藥提醒功能！' : '已暫停食藥提醒。');
  };

  const handleTestReminder = () => {
    if (settings.soundEnabled) {
      playReminderChime();
    }
    if ('Notification' in window && Notification.permission === 'granted') {
      try {
        new Notification('安心健康簿 · 食藥提醒測試', {
          body: '夠鐘食藥喇！請記得按時食藥同飲杯暖水。',
          icon: './icons/icon-192.png',
        });
      } catch {
        // Fallback for iOS/Safari
      }
    }
    showToast('已發送測試提醒！如未聽到提示音，請檢查手機有冇靜音。');
  };

  const handleDownloadBackup = async () => {
    try {
      const payload = await onExportJSON();
      const json = JSON.stringify(payload, null, 2);
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `安心健康簿_完整備份_${toLocalDateKey()}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast('已下載完整 JSON 備份檔案（包含藥物相片及全部紀錄）！');
    } catch {
      showToast('匯出備份失敗，請稍後再試。');
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as BackupPayload;
      if (
        !window.confirm(
          `確定要從呢個備份還原資料？（包含 ${parsed.medications?.length ?? 0} 種藥物、${parsed.bpRecords?.length ?? 0} 筆血壓紀錄，將會覆蓋現有資料）`
        )
      ) {
        return;
      }
      await onImportJSON(parsed);
      showToast('資料還原成功！');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '無法讀取備份檔案，請確認格式正確。');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-6 pb-8">
      {/* Feedback Toast Banner */}
      {statusMessage && (
        <div className="rounded-2xl border-2 border-teal-500 bg-teal-50 px-4 py-3 font-bold text-teal-900 shadow-sm">
          {statusMessage}
        </div>
      )}

      {/* 1. Routine Medications Management */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xl font-extrabold text-slate-900">常規藥物清單</h2>
          <button
            type="button"
            onClick={() => {
              setEditingMed(null);
              setShowMedForm(true);
            }}
            className="flex h-12 items-center gap-1.5 rounded-2xl bg-teal-700 px-4 font-bold text-white shadow-sm hover:bg-teal-800 active:scale-95"
          >
            <Plus className="w-5 h-5" />
            新增藥物
          </button>
        </div>

        {medications.length === 0 ? (
          <div className="rounded-3xl border-2 border-dashed border-slate-300 bg-white p-6 text-center text-slate-500">
            暫時未有藥物，點擊右上角「新增藥物」即可加入並影藥物相、設定每日次數與首次食藥時間。
          </div>
        ) : (
          <div className="space-y-3">
            {medications
              .filter((m) => m.active)
              .map((med) => {
                const stock = getMedicationStockInfo(med, medLogs);
                return (
                  <div
                    key={med.id}
                    className="flex items-center gap-3.5 rounded-3xl border-2 border-slate-200 bg-white p-4 shadow-xs"
                  >
                    {med.photoDataUrl ? (
                      <img
                        src={med.photoDataUrl}
                        alt={med.name}
                        className="h-18 w-18 shrink-0 rounded-2xl object-cover border border-slate-200"
                      />
                    ) : (
                      <div className="flex h-18 w-18 shrink-0 items-center justify-center rounded-2xl bg-slate-100 text-teal-700 border border-slate-200">
                        <Pill className="w-8 h-8" />
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <p className="text-lg font-extrabold text-slate-900 leading-snug">{med.name}</p>
                      <p className="text-sm font-bold text-teal-800 mt-0.5">
                        劑量：{med.dosage} · 每日 {med.timesPerDay} 次
                      </p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {med.doseTimes.map((t, idx) => (
                          <span
                            key={`${t}-${idx}`}
                            className="inline-flex items-center gap-1 rounded-lg bg-teal-50 border border-teal-200 px-2 py-0.5 text-xs font-bold text-teal-900"
                          >
                            <Clock className="w-3 h-3" />
                            {t}
                          </span>
                        ))}
                      </div>
                      {stock && (
                        <p
                          className={`mt-1.5 inline-block rounded-lg px-2 py-0.5 text-xs font-bold ${
                            stock.status === 'empty'
                              ? 'bg-red-100 text-red-900'
                              : stock.status === 'low'
                                ? 'bg-amber-100 text-amber-950'
                                : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {stock.status === 'empty'
                            ? '存量已食完（0 粒）'
                            : `剩餘約 ${stock.remaining} 粒 · 預計 ${formatDateHK(stock.estimatedRunOutDate)} 食完`}
                        </p>
                      )}
                      {med.notes && (
                        <p className="mt-1 text-xs text-slate-500 line-clamp-2">{med.notes}</p>
                      )}
                    </div>

                    <div className="flex flex-col gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingMed(med);
                          setShowMedForm(true);
                        }}
                        className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-700 active:bg-slate-200"
                        aria-label={`修改 ${med.name}`}
                      >
                        <Pencil className="w-5 h-5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (window.confirm(`確定要刪除「${med.name}」？`)) {
                            onDeleteMedication(med.id);
                          }
                        }}
                        className="flex h-11 w-11 items-center justify-center rounded-xl bg-red-50 text-red-700 active:bg-red-100"
                        aria-label={`刪除 ${med.name}`}
                      >
                        <Trash2 className="w-5 h-5" />
                      </button>
                    </div>
                  </div>
                );
              })}

            {/* Discontinued Medications Section */}
            {medications.some((m) => !m.active) && (
              <div className="rounded-3xl border border-slate-200 bg-slate-100/80 p-4 space-y-2.5">
                <p className="text-sm font-bold text-slate-600">已停用藥物（醫生無再配）</p>
                {medications
                  .filter((m) => !m.active)
                  .map((med) => (
                    <div
                      key={med.id}
                      className="flex items-center justify-between gap-3 rounded-2xl bg-white px-3.5 py-2.5 border border-slate-200"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-slate-600 line-through">{med.name}</p>
                        <p className="text-xs text-slate-500">劑量：{med.dosage}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onSaveMedication({
                            ...med,
                            active: true,
                            discontinuedAt: undefined,
                          });
                          showToast(`已重新啟用「${med.name}」`);
                        }}
                        className="shrink-0 rounded-xl bg-teal-50 border border-teal-300 px-3 py-1.5 text-xs font-bold text-teal-800"
                      >
                        重新啟用
                      </button>
                    </div>
                  ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 2. Reminder Settings (Auto-calculated from each medication) */}
      <section className="rounded-3xl border-2 border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <Bell className="w-6 h-6 text-teal-700" />
            <h2 className="text-xl font-extrabold text-slate-900">食藥提醒設定</h2>
          </div>
          <button
            type="button"
            onClick={handleTestReminder}
            className="rounded-xl bg-teal-50 border border-teal-300 px-3 py-1.5 text-sm font-bold text-teal-800 active:bg-teal-100"
          >
            測試提醒
          </button>
        </div>

        <div className="flex items-center justify-between rounded-2xl bg-slate-50 p-3.5">
          <div>
            <p className="font-bold text-slate-900">開啟定時提醒</p>
            <p className="text-xs text-slate-500">按每隻藥計算出嘅時間自動提醒</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.remindersEnabled}
            onClick={handleToggleReminders}
            className={`relative h-9 w-16 rounded-full transition ${
              settings.remindersEnabled ? 'bg-teal-600' : 'bg-slate-300'
            }`}
          >
            <span
              className={`absolute top-1 left-1 h-7 w-7 rounded-full bg-white shadow transition-transform ${
                settings.remindersEnabled ? 'translate-x-7' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        <div className="flex items-center justify-between rounded-2xl bg-slate-50 p-3.5">
          <div className="flex items-center gap-2">
            <Volume2 className="w-5 h-5 text-slate-600" />
            <div>
              <p className="font-bold text-slate-900">柔和提示音</p>
              <p className="text-xs text-slate-500">提醒時播放輕柔鈴聲</p>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.soundEnabled}
            onClick={() =>
              onUpdateSettings({ ...settings, soundEnabled: !settings.soundEnabled })
            }
            className={`relative h-9 w-16 rounded-full transition ${
              settings.soundEnabled ? 'bg-teal-600' : 'bg-slate-300'
            }`}
          >
            <span
              className={`absolute top-1 left-1 h-7 w-7 rounded-full bg-white shadow transition-transform ${
                settings.soundEnabled ? 'translate-x-7' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {/* Auto-calculated reminder schedule overview */}
        <div className="space-y-2 pt-1">
          <p className="text-sm font-bold text-slate-600">
            每日自動提醒時間表（按各藥物「首次時間 + 次數」自動生成）：
          </p>
          {reminderSummary.length === 0 ? (
            <p className="rounded-2xl bg-slate-50 px-4 py-3 text-sm text-slate-500">
              加入藥物後，系統會自動喺呢度列出每日所有提醒時間。
            </p>
          ) : (
            <div className="space-y-2">
              {reminderSummary.map(([timeStr, medNames]) => (
                <div
                  key={timeStr}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 px-3.5 py-2.5"
                >
                  <span className="inline-flex items-center gap-1.5 text-lg font-extrabold text-teal-800 shrink-0">
                    <Clock className="w-5 h-5" />
                    {timeStr}
                  </span>
                  <span className="text-sm font-semibold text-slate-700 text-right truncate">
                    {medNames.join('、')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 3. Accessibility & Profile */}
      <section className="rounded-3xl border-2 border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex items-center gap-2.5">
          <Type className="w-6 h-6 text-teal-700" />
          <h2 className="text-xl font-extrabold text-slate-900">顯示與個人稱呼</h2>
        </div>

        <div>
          <label className="block text-sm font-bold text-slate-700 mb-2">字體大小</label>
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => onUpdateSettings({ ...settings, fontSize: 'normal' })}
              className={`h-14 rounded-2xl border-2 font-bold ${
                settings.fontSize === 'normal'
                  ? 'border-teal-600 bg-teal-50 text-teal-900'
                  : 'border-slate-300 bg-white text-slate-700'
              }`}
            >
              標準大字 (18px)
            </button>
            <button
              type="button"
              onClick={() => onUpdateSettings({ ...settings, fontSize: 'large' })}
              className={`h-14 rounded-2xl border-2 text-lg font-bold ${
                settings.fontSize === 'large'
                  ? 'border-teal-600 bg-teal-50 text-teal-900'
                  : 'border-slate-300 bg-white text-slate-700'
              }`}
            >
              特大字體 (21px)
            </button>
          </div>
        </div>

        <div>
          <label className="block text-sm font-bold text-slate-700 mb-1.5">
            長輩 / 使用者稱呼{' '}
            <span className="font-normal text-slate-500">（顯示於覆診報告頂部）</span>
          </label>
          <input
            type="text"
            value={settings.userName}
            onChange={(e) => onUpdateSettings({ ...settings, userName: e.target.value })}
            placeholder="例如：陳伯伯、媽媽"
            className="h-13 w-full rounded-2xl border-2 border-slate-300 px-4 font-semibold text-slate-900 focus:border-teal-600 focus:outline-none"
          />
        </div>
      </section>

      {/* 3.5 AI Medication Label Scanner Settings (Hong Kong No-VPN Friendly) */}
      <section className="rounded-3xl border-2 border-indigo-200 bg-white p-5 shadow-xs space-y-4">
        <div className="flex items-center gap-2.5">
          <Sparkles className="w-6 h-6 text-indigo-700" />
          <h2 className="text-xl font-extrabold text-slate-900">AI 藥袋標籤辨識設定（香港適用）</h2>
        </div>
        <p className="text-sm text-slate-600 leading-relaxed">
          除了免費免 Key 嘅「增強版離線 OCR」外，亦可設定香港直連可用嘅 AI 視覺 API 進一步提升辨識準確度。API Key 只會存於你部手機本機。
        </p>

        {/* Provider Selector */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {(
            [
              { id: 'openrouter', label: 'OpenRouter（香港免 VPN）' },
              { id: 'custom', label: '自訂 OpenAI 兼容 API' },
              { id: 'gemini', label: 'Google Gemini（需海外）' },
            ] as Array<{ id: AIProviderType; label: string }>
          ).map((p) => {
            const active = (settings.aiProvider || 'openrouter') === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onUpdateSettings({ ...settings, aiProvider: p.id })}
                className={`h-12 rounded-2xl border-2 px-2 text-xs font-extrabold transition ${
                  active
                    ? 'border-indigo-700 bg-indigo-50 text-indigo-950'
                    : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        {/* Model Selector for OpenRouter */}
        {(settings.aiProvider || 'openrouter') === 'openrouter' && (
          <div>
            <label className="block text-xs font-bold text-slate-600 mb-1.5">
              辨識模型（OpenRouter 香港免 VPN 直連）
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {[
                { id: 'qwen/qwen2.5-vl-72b-instruct', label: 'Qwen2.5-VL 72B（繁中極準）' },
                { id: 'google/gemini-2.5-flash', label: 'Gemini 2.5 Flash（經 OpenRouter）' },
              ].map((m) => {
                const selected =
                  (settings.aiModel || 'qwen/qwen2.5-vl-72b-instruct') === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, aiModel: m.id })}
                    className={`h-11 rounded-xl border-2 px-3 text-xs font-bold ${
                      selected
                        ? 'border-indigo-700 bg-indigo-700 text-white'
                        : 'border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Custom Endpoint + Model fields */}
        {settings.aiProvider === 'custom' && (
          <div className="space-y-2.5">
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">
                API Endpoint（如阿里雲 DashScope / SiliconFlow）
              </label>
              <input
                type="url"
                value={settings.aiBaseUrl ?? ''}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, aiBaseUrl: e.target.value.trim() || undefined })
                }
                placeholder="https://api.siliconflow.cn/v1/chat/completions"
                className="h-12 w-full rounded-xl border-2 border-slate-300 px-3 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">視覺模型名稱</label>
              <input
                type="text"
                value={settings.aiModel ?? ''}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, aiModel: e.target.value.trim() || undefined })
                }
                placeholder="例如：Qwen/Qwen2.5-VL-72B-Instruct"
                className="h-12 w-full rounded-xl border-2 border-slate-300 px-3 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
              />
            </div>
          </div>
        )}

        {/* API Key Input */}
        <div className="flex items-center gap-2">
          <input
            type={showApiKey ? 'text' : 'password'}
            value={settings.aiApiKey ?? settings.geminiApiKey ?? ''}
            onChange={(e) =>
              onUpdateSettings({
                ...settings,
                aiApiKey: e.target.value.trim() || undefined,
              })
            }
            placeholder={
              (settings.aiProvider || 'openrouter') === 'openrouter'
                ? '貼上 sk-or-... 開頭嘅 OpenRouter API Key'
                : '貼上 API Key'
            }
            className="h-13 flex-1 rounded-2xl border-2 border-slate-300 px-4 text-base text-slate-900 focus:border-indigo-600 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setShowApiKey((v) => !v)}
            className="flex h-13 w-13 shrink-0 items-center justify-center rounded-2xl border-2 border-slate-300 bg-slate-50 text-slate-700"
            aria-label={showApiKey ? '隱藏 API Key' : '顯示 API Key'}
          >
            {showApiKey ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
          </button>
        </div>

        <div className="flex items-center justify-between text-xs">
          {(settings.aiProvider || 'openrouter') === 'openrouter' ? (
            <a
              href="https://openrouter.ai/keys"
              target="_blank"
              rel="noreferrer"
              className="font-bold text-indigo-700 underline"
            >
              前往 OpenRouter 申請 Key（香港直連免 VPN）↗
            </a>
          ) : settings.aiProvider === 'gemini' ? (
            <a
              href="https://aistudio.google.com/apikey"
              target="_blank"
              rel="noreferrer"
              className="font-bold text-indigo-700 underline"
            >
              前往 Google AI Studio ↗
            </a>
          ) : (
            <span className="text-slate-500">支援任何 OpenAI Vision 格式接口</span>
          )}
          {(settings.aiApiKey || settings.geminiApiKey) && (
            <span className="font-bold text-emerald-700">✓ 已設定 Key</span>
          )}
        </div>
      </section>

      {/* 4. JSON Backup & Restore */}
      <section className="rounded-3xl border-2 border-slate-200 bg-white p-5 shadow-xs space-y-4">
        <div>
          <h2 className="text-xl font-extrabold text-slate-900">資料備份與還原</h2>
          <p className="text-sm text-slate-600 mt-1">
            所有健康資料均安全儲存於本機，無需登入。更換手機前請先匯出 JSON 備份檔。
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={handleDownloadBackup}
            className="flex h-14 items-center justify-center gap-2 rounded-2xl bg-slate-900 font-bold text-white shadow-xs active:bg-slate-800"
          >
            <Download className="w-5 h-5" />
            匯出 JSON 備份
          </button>
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="flex h-14 items-center justify-center gap-2 rounded-2xl border-2 border-slate-800 bg-white font-bold text-slate-900 active:bg-slate-100"
          >
            <Upload className="w-5 h-5" />
            匯入 JSON 還原
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleImportFile}
            className="hidden"
          />
        </div>

        <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={async () => {
              if (window.confirm('確定要載入示範藥物及血壓數據？（會覆蓋現有紀錄）')) {
                await onRestoreSample();
                showToast('已載入示範資料。');
              }
            }}
            className="inline-flex h-11 items-center gap-1.5 rounded-xl bg-slate-100 px-3.5 text-sm font-bold text-slate-700"
          >
            <RefreshCw className="w-4 h-4" />
            載入示範資料
          </button>
          <button
            type="button"
            onClick={async () => {
              if (window.confirm('警告：此操作會永久清空所有藥物、食藥打卡及血壓紀錄！確定清空？')) {
                await onClearAll();
                showToast('已清空所有紀錄。');
              }
            }}
            className="inline-flex h-11 items-center gap-1.5 rounded-xl bg-red-50 px-3.5 text-sm font-bold text-red-700"
          >
            <Trash2 className="w-4 h-4" />
            清空全部資料
          </button>
        </div>
      </section>

      {/* 5. Add to Home Screen Guide */}
      <section className="rounded-3xl border-2 border-teal-200 bg-teal-50/70 p-5 space-y-3">
        <div className="flex items-center gap-2.5">
          <Smartphone className="w-6 h-6 text-teal-800" />
          <h2 className="text-lg font-extrabold text-teal-950">安裝到手機主畫面（離線可用）</h2>
        </div>

        {canInstallPWA && (
          <button
            type="button"
            onClick={onPromptInstallPWA}
            className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-teal-700 font-bold text-white shadow-md"
          >
            <Smartphone className="w-5 h-5" />
            一鍵安裝「安心健康簿」到桌面
          </button>
        )}

        <ul className="space-y-1.5 text-sm text-teal-950 leading-relaxed">
          <li>
            <span className="font-bold">iPhone (Safari)：</span>
            點選底部「分享」圖示 → 向下滑揀選「加入主畫面」→ 按右上角「新增」。
          </li>
          <li>
            <span className="font-bold">Android (Chrome)：</span>
            點選右上角「⋮」選單 → 揀選「加到主畫面」或「安裝應用程式」。
          </li>
        </ul>
      </section>

      {/* Add/Edit Medication Modal */}
      {showMedForm && (
        <MedicationFormModal
          initialMed={editingMed}
          settings={settings}
          onUpdateAISettings={(patch) => onUpdateSettings({ ...settings, ...patch })}
          onSave={(med) => {
            onSaveMedication(med);
            setShowMedForm(false);
            setEditingMed(null);
            showToast(`已儲存藥物「${med.name}」`);
          }}
          onClose={() => {
            setShowMedForm(false);
            setEditingMed(null);
          }}
        />
      )}
    </div>
  );
}
