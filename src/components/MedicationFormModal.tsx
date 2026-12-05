import React, { useRef, useState } from 'react';
import {
  Camera,
  Clock,
  FileText,
  Image as ImageIcon,
  Pill,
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

interface MedicationFormModalProps {
  initialMed?: Medication | null;
  onSave: (med: Medication) => void;
  onClose: () => void;
}

const NICKNAME_PRESETS = [
  '血壓藥',
  '糖尿藥',
  '膽固醇藥',
  '心臟藥',
  '去水丸',
  '標靶藥',
  '胃藥',
  '止痛藥',
  '通便藥',
  '維他命',
];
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
  onSave,
  onClose,
}: MedicationFormModalProps) {
  const [name, setName] = useState(initialMed?.name ?? '');
  const [officialName, setOfficialName] = useState(initialMed?.officialName ?? '');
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

  // Dual photos: 1. Pill photo, 2. Label/Bag photo
  const [photoDataUrl, setPhotoDataUrl] = useState<string | undefined>(
    initialMed?.photoDataUrl
  );
  const [labelPhotoDataUrl, setLabelPhotoDataUrl] = useState<string | undefined>(
    initialMed?.labelPhotoDataUrl
  );
  const [photoLoadingTarget, setPhotoLoadingTarget] = useState<'pill' | 'label' | null>(null);
  const [error, setError] = useState('');

  const pillCameraRef = useRef<HTMLInputElement>(null);
  const pillGalleryRef = useRef<HTMLInputElement>(null);
  const labelCameraRef = useRef<HTMLInputElement>(null);
  const labelGalleryRef = useRef<HTMLInputElement>(null);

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

  const handleFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'pill' | 'label'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoLoadingTarget(target);
    setError('');
    try {
      const maxDim = target === 'label' ? 960 : 560;
      const quality = target === 'label' ? 0.82 : 0.8;
      const compressed = await compressImageFile(file, maxDim, quality);
      if (target === 'pill') {
        setPhotoDataUrl(compressed);
      } else {
        setLabelPhotoDataUrl(compressed);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '處理相片失敗，請再試一次');
    } finally {
      setPhotoLoadingTarget(null);
      e.target.value = '';
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanOfficial = officialName.trim();
    if (!cleanName && !cleanOfficial) {
      setError('請輸入簡易稱呼（例如：血壓藥）或正宗藥名');
      return;
    }
    if (!dosage.trim()) {
      setError('請選擇或輸入每次服用劑量');
      return;
    }
    const cleanedTimes = doseTimes.map((t) => t || firstDoseTime || '08:00');
    const parsedTotal = totalQuantityStr.trim() ? Number(totalQuantityStr) : undefined;
    const validTotal =
      parsedTotal && !Number.isNaN(parsedTotal) && parsedTotal > 0 ? parsedTotal : undefined;
    const stockChanged = validTotal !== initialMed?.totalQuantity;

    const med: Medication = {
      id: initialMed?.id ?? generateId('med'),
      name: cleanName || cleanOfficial,
      officialName: cleanOfficial || undefined,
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
      labelPhotoDataUrl,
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
      aria-label={initialMed ? '修改藥物資料' : '新增藥物'}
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
          {/* PHOTO 1: Pill Appearance Photo */}
          <div className="rounded-2xl border-2 border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
            <label className="block font-bold text-slate-800">
              1️⃣ 藥丸相片{' '}
              <span className="text-sm font-normal text-slate-500">（影藥丸外形顏色，打卡時認藥用）</span>
            </label>

            <div className="flex items-center gap-3.5">
              {photoDataUrl ? (
                <div className="relative h-22 w-22 shrink-0 overflow-hidden rounded-2xl border-2 border-teal-500 bg-white">
                  <img
                    src={photoDataUrl}
                    alt="藥丸相片預覽"
                    className="h-full w-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => setPhotoDataUrl(undefined)}
                    className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-red-600 text-white shadow"
                    aria-label="移除藥丸相片"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <div className="flex h-22 w-22 shrink-0 items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-white text-slate-400">
                  <Pill className="w-9 h-9" />
                </div>
              )}

              <div className="flex flex-1 flex-col gap-2">
                <button
                  type="button"
                  disabled={photoLoadingTarget !== null}
                  onClick={() => pillCameraRef.current?.click()}
                  className="flex h-11 items-center justify-center gap-2 rounded-xl bg-teal-600 px-3 text-sm font-bold text-white shadow-xs active:bg-teal-700"
                >
                  <Camera className="w-4 h-4" />
                  {photoLoadingTarget === 'pill' ? '處理中...' : '影藥丸相'}
                </button>
                <button
                  type="button"
                  disabled={photoLoadingTarget !== null}
                  onClick={() => pillGalleryRef.current?.click()}
                  className="flex h-11 items-center justify-center gap-2 rounded-xl border-2 border-slate-300 bg-white px-3 text-sm font-bold text-slate-700 active:bg-slate-100"
                >
                  <ImageIcon className="w-4 h-4" />
                  從相簿揀選
                </button>
                <input
                  ref={pillCameraRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => handleFileChange(e, 'pill')}
                  className="hidden"
                />
                <input
                  ref={pillGalleryRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleFileChange(e, 'pill')}
                  className="hidden"
                />
              </div>
            </div>
          </div>

          {/* PHOTO 2: Medication Label / Bag Photo */}
          <div className="rounded-2xl border-2 border-indigo-200 bg-indigo-50/50 p-3.5 space-y-3">
            <label className="block font-bold text-indigo-950">
              2️⃣ 藥物標籤／藥袋相片
            </label>

            <div className="flex items-center gap-3.5">
              {labelPhotoDataUrl ? (
                <div className="relative h-22 w-22 shrink-0 overflow-hidden rounded-2xl border-2 border-indigo-500 bg-white">
                  <img
                    src={labelPhotoDataUrl}
                    alt="藥物標籤相片預覽"
                    className="h-full w-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => setLabelPhotoDataUrl(undefined)}
                    className="absolute right-1 top-1 flex h-7 w-7 items-center justify-center rounded-full bg-red-600 text-white shadow"
                    aria-label="移除藥物標籤相片"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <div className="flex h-22 w-22 shrink-0 items-center justify-center rounded-2xl border-2 border-dashed border-indigo-300 bg-white text-indigo-400">
                  <FileText className="w-9 h-9" />
                </div>
              )}

              <div className="flex flex-1 flex-col gap-2">
                <button
                  type="button"
                  disabled={photoLoadingTarget !== null}
                  onClick={() => labelCameraRef.current?.click()}
                  className="flex h-11 items-center justify-center gap-2 rounded-xl bg-indigo-700 px-3 text-sm font-bold text-white shadow-xs active:bg-indigo-800"
                >
                  <Camera className="w-4 h-4" />
                  {photoLoadingTarget === 'label' ? '處理中...' : '影藥袋標籤'}
                </button>
                <button
                  type="button"
                  disabled={photoLoadingTarget !== null}
                  onClick={() => labelGalleryRef.current?.click()}
                  className="flex h-11 items-center justify-center gap-2 rounded-xl border-2 border-indigo-300 bg-white px-3 text-sm font-bold text-indigo-900 active:bg-indigo-100"
                >
                  <ImageIcon className="w-4 h-4" />
                  從相簿揀選標籤
                </button>
                <input
                  ref={labelCameraRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => handleFileChange(e, 'label')}
                  className="hidden"
                />
                <input
                  ref={labelGalleryRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleFileChange(e, 'label')}
                  className="hidden"
                />
              </div>
            </div>
          </div>

          {/* Medication Nickname + Official Name */}
          <div className="space-y-4">
            <div>
              <label className="block font-bold text-slate-800 mb-1.5">簡易稱呼</label>
              <div className="flex flex-wrap gap-2 mb-2.5">
                {NICKNAME_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setName(preset)}
                    className={`h-10 rounded-xl border-2 px-3 text-sm font-bold transition ${
                      name === preset
                        ? 'border-teal-700 bg-teal-700 text-white'
                        : 'border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：血壓藥、去水丸、白色細粒"
                className="h-14 w-full rounded-2xl border-2 border-slate-300 bg-white px-4 text-lg font-semibold text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-800 mb-1.5">
                正宗藥名／學名{' '}
                <span className="text-sm font-normal text-slate-500">（選填）</span>
              </label>
              <input
                type="text"
                value={officialName}
                onChange={(e) => setOfficialName(e.target.value)}
                placeholder="例如：Amlodipine 5mg、Metformin 500mg"
                className="h-13 w-full rounded-2xl border-2 border-slate-300 bg-slate-50 px-4 text-base font-medium text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
              />
            </div>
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
            <label className="block font-bold text-slate-800 mb-2">每日服用次數 *</label>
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

            {/* Calculated Dose Times Preview */}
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
                <span className="text-sm font-normal text-slate-500">（選填，藥物標籤TAB的數字）</span>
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
            {Number(totalQuantityStr) > 0 &&
              (() => {
                const perDose = parseDosageQuantity(dosage);
                const daily = Number((perDose * timesPerDay).toFixed(1));
                const days = daily > 0 ? Math.ceil(Number(totalQuantityStr) / daily) : 0;
                const lastDay = shiftDateKey(toLocalDateKey(), Math.max(0, days - 1));
                const runOut = shiftDateKey(lastDay, 1);
                return (
                  <p className="rounded-xl bg-teal-50 border border-teal-200 px-3 py-2 text-sm font-bold text-teal-900">
                    每日共需 {daily} 粒，可食約 {days} 日（食至 {formatDateHK(lastDay)}，預計 {formatDateHK(runOut)} 食完）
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
