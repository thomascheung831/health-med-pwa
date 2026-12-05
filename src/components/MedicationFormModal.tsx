import React, { useRef, useState } from 'react';
import {
  Camera,
  Clock,
  Image as ImageIcon,
  Loader2,
  Pill,
  ScanText,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { Medication } from '../types/health';
import {
  calculateDoseTimes,
  compressImageFile,
  formatDateHK,
  generateId,
  getCurrentTimeHHMM,
  getDefaultIntervalHours,
  parseDosageQuantity,
  shiftDateKey,
  toLocalDateKey,
} from '../utils/healthHelpers';
import {
  ParsedLabelResult,
  scanLabelWithGemini,
  scanLabelWithLocalOCR,
} from '../utils/labelScanner';

interface MedicationFormModalProps {
  initialMed?: Medication | null;
  geminiApiKey?: string;
  onSaveGeminiApiKey?: (key: string) => void;
  onSave: (med: Medication) => void;
  onClose: () => void;
}

const DOSAGE_OPTIONS = [
  '半粒',
  '1 粒',
  '1 粒半',
  '2 粒',
  '3 粒',
  '1 包',
  '5ml（1 匙）',
  '10ml（2 匙）',
];
const STOCK_PRESETS = [14, 28, 30, 60, 90];
const FREQUENCY_OPTIONS = [1, 2, 3, 4, 5, 6];
const INTERVAL_OPTIONS = [
  { hours: 3, label: '每 3 小時' },
  { hours: 4, label: '每 4 小時' },
  { hours: 6, label: '每 6 小時' },
  { hours: 8, label: '每 8 小時' },
  { hours: 12, label: '每 12 小時' },
];

export function MedicationFormModal({
  initialMed,
  geminiApiKey,
  onSaveGeminiApiKey,
  onSave,
  onClose,
}: MedicationFormModalProps) {
  const [name, setName] = useState(initialMed?.name ?? '');
  const initialDosage = initialMed?.dosage ?? '1 粒';
  const [dosage, setDosage] = useState(initialDosage);
  const [isCustomDosage, setIsCustomDosage] = useState(
    Boolean(initialMed?.dosage && !DOSAGE_OPTIONS.includes(initialMed.dosage))
  );
  const defaultNowTime = initialMed?.firstDoseTime ?? getCurrentTimeHHMM();
  const [timesPerDay, setTimesPerDay] = useState<number>(initialMed?.timesPerDay ?? 1);
  const [firstDoseTime, setFirstDoseTime] = useState<string>(defaultNowTime);
  const [intervalHours, setIntervalHours] = useState<number>(
    initialMed?.intervalHours ?? getDefaultIntervalHours(initialMed?.timesPerDay ?? 1)
  );
  const [doseTimes, setDoseTimes] = useState<string[]>(() =>
    initialMed?.doseTimes?.length
      ? initialMed.doseTimes
      : calculateDoseTimes(defaultNowTime, 1, 24)
  );
  const [totalQuantityStr, setTotalQuantityStr] = useState<string>(
    initialMed?.totalQuantity ? String(initialMed.totalQuantity) : ''
  );
  const [notes, setNotes] = useState(initialMed?.notes ?? '');
  const [photoDataUrl, setPhotoDataUrl] = useState<string | undefined>(
    initialMed?.photoDataUrl
  );
  const [photoLoading, setPhotoLoading] = useState(false);
  const [scanningEngine, setScanningEngine] = useState<'gemini' | 'ocr' | null>(null);
  const [ocrProgress, setOcrProgress] = useState<number>(0);
  const [scanBanner, setScanBanner] = useState<string>('');
  const [rawOcrText, setRawOcrText] = useState<string>('');
  const [showKeyPrompt, setShowKeyPrompt] = useState(false);
  const [inlineApiKey, setInlineApiKey] = useState(geminiApiKey ?? '');
  const [error, setError] = useState('');

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const handleSelectFrequency = (nextFreq: number) => {
    const nextInterval = getDefaultIntervalHours(nextFreq);
    setTimesPerDay(nextFreq);
    setIntervalHours(nextInterval);
    setDoseTimes(calculateDoseTimes(firstDoseTime, nextFreq, nextInterval));
  };

  const handleFirstDoseTimeChange = (nextTime: string) => {
    setFirstDoseTime(nextTime);
    setDoseTimes(calculateDoseTimes(nextTime, timesPerDay, intervalHours));
  };

  const handleSelectInterval = (nextInterval: number) => {
    setIntervalHours(nextInterval);
    setDoseTimes(calculateDoseTimes(firstDoseTime, timesPerDay, nextInterval));
  };

  const handleSingleDoseTimeChange = (index: number, value: string) => {
    setDoseTimes((prev) => {
      const next = [...prev];
      next[index] = value;
      return next;
    });
    if (index === 0) {
      setFirstDoseTime(value);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoLoading(true);
    setError('');
    setScanBanner('');
    setRawOcrText('');
    try {
      // Keep higher resolution (960px) so pill-bag text remains crisp for OCR & AI reading
      const compressed = await compressImageFile(file, 960, 0.84);
      setPhotoDataUrl(compressed);
    } catch (err) {
      setError(err instanceof Error ? err.message : '處理相片失敗，請再試一次');
    } finally {
      setPhotoLoading(false);
      e.target.value = '';
    }
  };

  const applyParsedResult = (res: ParsedLabelResult) => {
    const filledFields: string[] = [];
    if (res.name) {
      setName(res.name);
      filledFields.push('藥名');
    }
    if (res.dosage) {
      setDosage(res.dosage);
      setIsCustomDosage(!DOSAGE_OPTIONS.includes(res.dosage));
      filledFields.push('劑量');
    }
    const nextFreq = res.timesPerDay ?? timesPerDay;
    const nextInterval = res.intervalHours ?? (res.timesPerDay ? getDefaultIntervalHours(res.timesPerDay) : intervalHours);
    if (res.timesPerDay || res.intervalHours) {
      setTimesPerDay(nextFreq);
      setIntervalHours(nextInterval);
      setDoseTimes(calculateDoseTimes(firstDoseTime, nextFreq, nextInterval));
      if (res.timesPerDay) filledFields.push(`每日 ${nextFreq} 次`);
    }
    if (res.totalQuantity) {
      setTotalQuantityStr(String(res.totalQuantity));
      filledFields.push(`總數 ${res.totalQuantity} 粒`);
    }
    if (res.notes) {
      setNotes(res.notes);
      filledFields.push('備註');
    }
    if (res.rawText) {
      setRawOcrText(res.rawText);
    }

    const engineLabel = res.engine === 'gemini' ? 'AI 智能辨識' : '本機 OCR 辨識';
    if (filledFields.length > 0) {
      setScanBanner(
        `${engineLabel}完成（已自動填入：${filledFields.join('、')}）！請務必核對清楚所有數值再按「儲存藥物」。`
      );
    } else {
      setScanBanner(
        `${engineLabel}未能自動配對到明確食藥指示，請確認相片文字清晰無反光，或手動點選以下欄位。`
      );
    }
  };

  const handleScanGemini = async (overrideKey?: string) => {
    if (!photoDataUrl) {
      setError('請先影一張藥袋標籤相片或從相簿揀選。');
      return;
    }
    const keyToUse = (overrideKey ?? geminiApiKey ?? inlineApiKey).trim();
    if (!keyToUse) {
      setShowKeyPrompt(true);
      return;
    }
    setShowKeyPrompt(false);
    setScanningEngine('gemini');
    setError('');
    setScanBanner('');
    try {
      const result = await scanLabelWithGemini(photoDataUrl, keyToUse);
      applyParsedResult(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI 辨識失敗，請稍後再試。');
    } finally {
      setScanningEngine(null);
    }
  };

  const handleScanLocalOCR = async () => {
    if (!photoDataUrl) {
      setError('請先影一張藥袋標籤相片或從相簿揀選。');
      return;
    }
    setScanningEngine('ocr');
    setOcrProgress(5);
    setError('');
    setScanBanner('');
    try {
      const result = await scanLabelWithLocalOCR(photoDataUrl, setOcrProgress);
      applyParsedResult(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : '本機 OCR 辨識失敗，請確認網絡（首次需下載語言包）或改用人手輸入。');
    } finally {
      setScanningEngine(null);
      setOcrProgress(0);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('請輸入藥物名稱');
      return;
    }
    if (!dosage.trim()) {
      setError('請輸入每次服用劑量（例如：1 粒、半粒）');
      return;
    }
    const cleanedTimes = doseTimes.map((t) => t || firstDoseTime || '08:00');
    const parsedTotal = totalQuantityStr.trim() ? Number(totalQuantityStr) : undefined;
    const validTotal =
      parsedTotal && !Number.isNaN(parsedTotal) && parsedTotal > 0 ? parsedTotal : undefined;
    const stockChanged = validTotal !== initialMed?.totalQuantity;

    const med: Medication = {
      id: initialMed?.id ?? generateId('med'),
      name: name.trim(),
      dosage: dosage.trim(),
      quantityPerDose: parseDosageQuantity(dosage),
      totalQuantity: validTotal,
      stockUpdatedAt: validTotal
        ? stockChanged || !initialMed?.stockUpdatedAt
          ? new Date().toISOString()
          : initialMed.stockUpdatedAt
        : undefined,
      startDate: initialMed?.startDate ?? toLocalDateKey(),
      timesPerDay,
      firstDoseTime: cleanedTimes[0] || firstDoseTime || '08:00',
      intervalHours,
      doseTimes: cleanedTimes,
      notes: notes.trim() || undefined,
      photoDataUrl,
      active: initialMed?.active ?? true,
      discontinuedAt: initialMed?.discontinuedAt,
      createdAt: initialMed?.createdAt ?? new Date().toISOString(),
    };
    onSave(med);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/60 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={initialMed ? '修改藥物資料' : '新增常規藥物'}
    >
      <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white shadow-2xl border border-slate-200">
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between bg-teal-700 px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <Pill className="w-7 h-7" />
            <h2 className="text-xl font-bold">
              {initialMed ? '修改藥物資料' : '新增藥物'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-white/15 hover:bg-white/25"
            aria-label="關閉"
          >
            <X className="w-6 h-6" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-5">
          {/* Pill Photo Section */}
          <div>
            <label className="block font-bold text-slate-800 mb-2">
              藥物相片{' '}
              <span className="text-sm font-normal text-slate-500">
                （影低藥丸或藥袋，方便認清楚）
              </span>
            </label>

            <div className="flex items-center gap-4">
              {photoDataUrl ? (
                <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-2xl border-2 border-teal-500 bg-slate-100">
                  <img
                    src={photoDataUrl}
                    alt="藥物相片預覽"
                    className="h-full w-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => setPhotoDataUrl(undefined)}
                    className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-full bg-red-600 text-white shadow"
                    aria-label="移除相片"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <div className="flex h-24 w-24 shrink-0 items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 text-slate-400">
                  <Pill className="w-10 h-10" />
                </div>
              )}

              <div className="flex flex-1 flex-col gap-2.5">
                <button
                  type="button"
                  disabled={photoLoading}
                  onClick={() => cameraInputRef.current?.click()}
                  className="flex h-12 items-center justify-center gap-2 rounded-2xl bg-teal-600 px-4 text-base font-bold text-white shadow-xs active:bg-teal-700"
                >
                  <Camera className="w-5 h-5" />
                  {photoLoading ? '處理中...' : '即時影藥物相'}
                </button>
                <button
                  type="button"
                  disabled={photoLoading}
                  onClick={() => galleryInputRef.current?.click()}
                  className="flex h-12 items-center justify-center gap-2 rounded-2xl border-2 border-slate-300 bg-white px-4 text-base font-bold text-slate-700 active:bg-slate-100"
                >
                  <ImageIcon className="w-5 h-5" />
                  從相簿揀選
                </button>

                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <input
                  ref={galleryInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </div>
            </div>

            {/* Auto-read Medication Label Section (Both Gemini AI & Local OCR) */}
            {photoDataUrl && (
              <div className="mt-3 rounded-2xl border-2 border-indigo-200 bg-indigo-50/70 p-3.5 space-y-2.5">
                <p className="text-sm font-extrabold text-indigo-950">
                  自動讀取藥袋標籤（自動填入藥名、劑量、次數及總粒數）：
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={scanningEngine !== null}
                    onClick={() => handleScanGemini()}
                    className="flex h-12 items-center justify-center gap-1.5 rounded-xl bg-indigo-700 px-3 text-sm font-bold text-white shadow-xs active:bg-indigo-800 disabled:opacity-60"
                  >
                    {scanningEngine === 'gemini' ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        AI 辨識中...
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4" />
                        AI 智能讀標籤（最準）
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={scanningEngine !== null}
                    onClick={handleScanLocalOCR}
                    className="flex h-12 items-center justify-center gap-1.5 rounded-xl border-2 border-indigo-700 bg-white px-3 text-sm font-bold text-indigo-900 active:bg-indigo-100 disabled:opacity-60"
                  >
                    {scanningEngine === 'ocr' ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        本機辨識中 {ocrProgress}%
                      </>
                    ) : (
                      <>
                        <ScanText className="w-4 h-4" />
                        本機 OCR（免 Key）
                      </>
                    )}
                  </button>
                </div>

                {/* Inline Gemini API Key Prompt if not yet configured */}
                {showKeyPrompt && (
                  <div className="rounded-xl border border-indigo-300 bg-white p-3 space-y-2">
                    <p className="text-xs font-bold text-slate-800">
                      首次使用 AI 讀標籤需輸入免費 Gemini API Key（只存於你部手機）：
                    </p>
                    <input
                      type="password"
                      value={inlineApiKey}
                      onChange={(e) => setInlineApiKey(e.target.value)}
                      placeholder="貼上 AIza... 開頭嘅 Gemini API Key"
                      className="h-11 w-full rounded-xl border-2 border-slate-300 px-3 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <a
                        href="https://aistudio.google.com/apikey"
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs font-bold text-indigo-700 underline"
                      >
                        免費申請 Key ↗
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          const trimmed = inlineApiKey.trim();
                          if (!trimmed) return;
                          onSaveGeminiApiKey?.(trimmed);
                          handleScanGemini(trimmed);
                        }}
                        className="h-10 rounded-xl bg-indigo-700 px-4 text-xs font-bold text-white"
                      >
                        儲存並立即辨識
                      </button>
                    </div>
                  </div>
                )}

                {scanBanner && (
                  <p className="rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-950 leading-relaxed">
                    {scanBanner}
                  </p>
                )}

                {rawOcrText && (
                  <details className="text-xs text-slate-600">
                    <summary className="cursor-pointer font-bold text-indigo-800">
                      查看本機 OCR 讀出嘅原始文字
                    </summary>
                    <pre className="mt-1.5 max-h-28 overflow-y-auto whitespace-pre-wrap rounded-xl bg-white p-2 border border-slate-200 text-[11px]">
                      {rawOcrText}
                    </pre>
                  </details>
                )}
              </div>
            )}
          </div>

          {/* Medication Name */}
          <div>
            <label className="block font-bold text-slate-800 mb-1.5">藥物名稱 *</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如：降血壓藥（脈優）"
              className="h-14 w-full rounded-2xl border-2 border-slate-300 bg-white px-4 text-lg font-semibold text-slate-900 focus:border-teal-600 focus:outline-none"
              required
            />
          </div>

          {/* Dosage (Button Selector for Elderly Accessibility) */}
          <div>
            <label className="block font-bold text-slate-800 mb-2">每次劑量 *</label>
            <div className="grid grid-cols-3 gap-2.5">
              {DOSAGE_OPTIONS.map((opt) => {
                const selected = !isCustomDosage && dosage === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => {
                      setIsCustomDosage(false);
                      setDosage(opt);
                    }}
                    className={`h-13 rounded-2xl border-2 px-2 font-extrabold transition ${
                      selected
                        ? 'border-teal-600 bg-teal-50 text-teal-900 shadow-xs'
                        : 'border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    {opt}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  setIsCustomDosage(true);
                  if (DOSAGE_OPTIONS.includes(dosage)) {
                    setDosage('');
                  }
                }}
                className={`h-13 rounded-2xl border-2 px-2 font-extrabold transition ${
                  isCustomDosage
                    ? 'border-teal-600 bg-teal-50 text-teal-900 shadow-xs'
                    : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                其他
              </button>
            </div>
            {isCustomDosage && (
              <input
                type="text"
                value={dosage}
                onChange={(e) => setDosage(e.target.value)}
                placeholder="請輸入自訂劑量（例如：4 粒、15ml）"
                className="mt-2.5 h-13 w-full rounded-2xl border-2 border-teal-400 bg-white px-4 text-base font-semibold text-slate-900 focus:border-teal-600 focus:outline-none"
                required
              />
            )}
          </div>

          {/* Times Per Day */}
          <div>
            <label className="block font-bold text-slate-800 mb-2">
              每日服用次數 *
            </label>
            <div className="grid grid-cols-3 gap-2.5">
              {FREQUENCY_OPTIONS.map((freq) => {
                const selected = timesPerDay === freq;
                return (
                  <button
                    key={freq}
                    type="button"
                    onClick={() => handleSelectFrequency(freq)}
                    className={`h-13 rounded-2xl border-2 font-extrabold transition ${
                      selected
                        ? 'border-teal-600 bg-teal-50 text-teal-900 shadow-xs'
                        : 'border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    每日 {freq} 次
                  </button>
                );
              })}
            </div>
          </div>

          {/* First Dose Time & Interval */}
          <div className="rounded-2xl border-2 border-teal-200 bg-teal-50/60 p-4 space-y-4">
            <div>
              <label className="flex items-center gap-1.5 font-bold text-teal-950 mb-1.5">
                <Clock className="w-5 h-5 text-teal-700" />
                首次服用時間 *
              </label>
              <input
                type="time"
                value={firstDoseTime}
                onChange={(e) => handleFirstDoseTimeChange(e.target.value)}
                className="h-14 w-full rounded-2xl border-2 border-teal-300 bg-white px-4 text-xl font-extrabold text-slate-900 focus:border-teal-600 focus:outline-none"
                required
              />
            </div>

            {timesPerDay > 1 && (
              <div>
                <label className="block text-sm font-bold text-teal-950 mb-2">
                  每次相隔時間（自動計出其餘提醒時間）
                </label>
                <div className="flex flex-wrap gap-2">
                  {INTERVAL_OPTIONS.map((opt) => {
                    const selected = intervalHours === opt.hours;
                    return (
                      <button
                        key={opt.hours}
                        type="button"
                        onClick={() => handleSelectInterval(opt.hours)}
                        className={`h-11 rounded-xl border-2 px-3.5 text-sm font-bold transition ${
                          selected
                            ? 'border-teal-700 bg-teal-700 text-white'
                            : 'border-teal-200 bg-white text-teal-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Calculated Dose Times Preview (and optional fine-tune) */}
            <div className="space-y-2 pt-1">
              <p className="text-sm font-bold text-teal-950">
                每日食藥提醒時間（共 {doseTimes.length} 次，可按需要微調）：
              </p>
              <div className="space-y-2">
                {doseTimes.map((t, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-3 rounded-xl border border-teal-200 bg-white px-3.5 py-2"
                  >
                    <span className="font-bold text-slate-800">
                      第 {idx + 1} 次{idx === 0 ? '（首次）' : ''}
                    </span>
                    <input
                      type="time"
                      value={t}
                      onChange={(e) => handleSingleDoseTimeChange(idx, e.target.value)}
                      className="h-11 rounded-xl border-2 border-slate-300 bg-white px-3 text-base font-bold text-slate-900 focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Optional Total Stock Quantity */}
          <div className="rounded-2xl border-2 border-slate-200 bg-slate-50 p-4 space-y-3">
            <div>
              <label className="block font-bold text-slate-800">
                藥物總數量（粒／包）{' '}
                <span className="text-sm font-normal text-slate-500">（選填，快食完時會自動提醒）</span>
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setTotalQuantityStr('')}
                className={`h-11 rounded-xl border-2 px-3 text-sm font-bold transition ${
                  !totalQuantityStr
                    ? 'border-slate-700 bg-slate-800 text-white'
                    : 'border-slate-300 bg-white text-slate-700'
                }`}
              >
                不設定
              </button>
              {STOCK_PRESETS.map((qty) => (
                <button
                  key={qty}
                  type="button"
                  onClick={() => setTotalQuantityStr(String(qty))}
                  className={`h-11 rounded-xl border-2 px-3 text-sm font-bold transition ${
                    totalQuantityStr === String(qty)
                      ? 'border-teal-700 bg-teal-700 text-white'
                      : 'border-slate-300 bg-white text-slate-700'
                  }`}
                >
                  {qty} 粒
                </button>
              ))}
            </div>
            <input
              type="number"
              inputMode="decimal"
              min="1"
              step="0.5"
              value={totalQuantityStr}
              onChange={(e) => setTotalQuantityStr(e.target.value)}
              placeholder="或自行輸入總粒數（例如：45）"
              className="h-13 w-full rounded-2xl border-2 border-slate-300 bg-white px-4 text-base font-bold text-slate-900 focus:border-teal-600 focus:outline-none"
            />
            {Number(totalQuantityStr) > 0 && (() => {
              const perDose = parseDosageQuantity(dosage);
              const daily = Number((perDose * timesPerDay).toFixed(1));
              const days = daily > 0 ? Math.floor(Number(totalQuantityStr) / daily) : 0;
              const runOut = shiftDateKey(toLocalDateKey(), days);
              return (
                <p className="rounded-xl bg-teal-50 border border-teal-200 px-3 py-2 text-sm font-bold text-teal-900">
                  每日共需 {daily} 粒，預計可食約 {days} 日（約 {formatDateHK(runOut)} 食完）
                </p>
              );
            })()}
          </div>

          {/* Notes */}
          <div>
            <label className="block font-bold text-slate-800 mb-1.5">
              服藥備註{' '}
              <span className="text-sm font-normal text-slate-500">（選填，如：飯後食、空肚食）</span>
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              placeholder="例如：飯後溫水吞服、白色圓形藥丸"
              className="w-full rounded-2xl border-2 border-slate-300 bg-white px-4 py-3 text-base text-slate-900 focus:border-teal-600 focus:outline-none"
            />
          </div>

          {error && (
            <p className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 font-semibold text-red-800">
              {error}
            </p>
          )}

          {/* Actions */}
          <div className="flex gap-3 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="h-14 flex-1 rounded-2xl border-2 border-slate-300 bg-white font-bold text-slate-700"
            >
              取消
            </button>
            <button
              type="submit"
              className="h-14 flex-[2] rounded-2xl bg-teal-700 font-bold text-white shadow-md hover:bg-teal-800 active:scale-[0.99]"
            >
              儲存藥物
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
