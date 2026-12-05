import React, { useRef, useState } from 'react';
import { Camera, Clock, Image as ImageIcon, Pill, Trash2, X } from 'lucide-react';
import { Medication, TIME_SLOTS, TIME_SLOT_MAP, TimeSlotId } from '../types/health';
import { compressImageFile, generateId } from '../utils/healthHelpers';
import { SlotIcon } from './SlotIcon';

interface MedicationFormModalProps {
  initialMed?: Medication | null;
  defaultSlotTimes?: Record<TimeSlotId, string>;
  onSave: (med: Medication) => void;
  onClose: () => void;
}

export function MedicationFormModal({
  initialMed,
  defaultSlotTimes,
  onSave,
  onClose,
}: MedicationFormModalProps) {
  const [name, setName] = useState(initialMed?.name ?? '');
  const [dosage, setDosage] = useState(initialMed?.dosage ?? '1 粒');
  const [slots, setSlots] = useState<TimeSlotId[]>(
    initialMed?.slots ?? ['morning_after']
  );
  const [slotTimes, setSlotTimes] = useState<Partial<Record<TimeSlotId, string>>>(() => {
    const initial: Partial<Record<TimeSlotId, string>> = {};
    for (const s of TIME_SLOTS) {
      initial[s.id] =
        initialMed?.slotTimes?.[s.id] ||
        defaultSlotTimes?.[s.id] ||
        s.defaultTime;
    }
    return initial;
  });
  const [notes, setNotes] = useState(initialMed?.notes ?? '');
  const [photoDataUrl, setPhotoDataUrl] = useState<string | undefined>(
    initialMed?.photoDataUrl
  );
  const [photoLoading, setPhotoLoading] = useState(false);
  const [error, setError] = useState('');

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const toggleSlot = (slotId: TimeSlotId) => {
    setSlots((prev) =>
      prev.includes(slotId) ? prev.filter((s) => s !== slotId) : [...prev, slotId]
    );
  };

  const handleSlotTimeChange = (slotId: TimeSlotId, value: string) => {
    setSlotTimes((prev) => ({ ...prev, [slotId]: value }));
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPhotoLoading(true);
    setError('');
    try {
      const compressed = await compressImageFile(file, 480, 0.78);
      setPhotoDataUrl(compressed);
    } catch (err) {
      setError(err instanceof Error ? err.message : '處理相片失敗，請再試一次');
    } finally {
      setPhotoLoading(false);
      e.target.value = '';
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
    if (slots.length === 0) {
      setError('請最少揀選一個服用時段');
      return;
    }
    const selectedSlotTimes: Partial<Record<TimeSlotId, string>> = {};
    for (const s of slots) {
      selectedSlotTimes[s] = slotTimes[s] || TIME_SLOT_MAP[s].defaultTime;
    }
    const med: Medication = {
      id: initialMed?.id ?? generateId('med'),
      name: name.trim(),
      dosage: dosage.trim(),
      slots,
      slotTimes: selectedSlotTimes,
      notes: notes.trim() || undefined,
      photoDataUrl,
      active: initialMed?.active ?? true,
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
              {initialMed ? '修改藥物資料' : '新增常規藥物'}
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
              藥物相片 <span className="text-sm font-normal text-slate-500">（影低藥丸或藥袋，方便認清楚）</span>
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

          {/* Dosage */}
          <div>
            <label className="block font-bold text-slate-800 mb-1.5">每次劑量 *</label>
            <input
              type="text"
              value={dosage}
              onChange={(e) => setDosage(e.target.value)}
              placeholder="例如：1 粒（5mg）、半粒、10ml"
              className="h-14 w-full rounded-2xl border-2 border-slate-300 bg-white px-4 text-lg font-semibold text-slate-900 focus:border-teal-600 focus:outline-none"
              required
            />
          </div>

          {/* Time Slots */}
          <div>
            <label className="block font-bold text-slate-800 mb-2">
              每日服用時段 * <span className="text-sm font-normal text-slate-500">（可複選）</span>
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {TIME_SLOTS.map((slot) => {
                const selected = slots.includes(slot.id);
                return (
                  <button
                    key={slot.id}
                    type="button"
                    onClick={() => toggleSlot(slot.id)}
                    className={`flex h-14 items-center justify-center gap-2 rounded-2xl border-2 px-3 font-bold transition ${
                      selected
                        ? 'border-teal-600 bg-teal-50 text-teal-900 shadow-xs'
                        : 'border-slate-300 bg-white text-slate-600'
                    }`}
                  >
                    <SlotIcon slot={slot.id} className="w-5 h-5 shrink-0" />
                    <span>{slot.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Per-slot exact intake time pickers */}
            {slots.length > 0 && (
              <div className="mt-3 rounded-2xl border-2 border-teal-200 bg-teal-50/60 p-3.5 space-y-2.5">
                <p className="flex items-center gap-1.5 text-sm font-bold text-teal-950">
                  <Clock className="w-4 h-4 text-teal-700" />
                  設定食藥時間（可自行修改）
                </p>
                {TIME_SLOTS.filter((s) => slots.includes(s.id)).map((slot) => (
                  <div
                    key={slot.id}
                    className="flex items-center justify-between gap-3 rounded-xl bg-white px-3 py-2 border border-teal-200"
                  >
                    <span className="font-bold text-slate-800">{slot.label}</span>
                    <input
                      type="time"
                      value={slotTimes[slot.id] || slot.defaultTime}
                      onChange={(e) => handleSlotTimeChange(slot.id, e.target.value)}
                      className="h-11 rounded-xl border-2 border-slate-300 bg-white px-3 text-base font-bold text-slate-900 focus:border-teal-600 focus:outline-none"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Notes */}
          <div>
            <label className="block font-bold text-slate-800 mb-1.5">
              服藥備註 <span className="text-sm font-normal text-slate-500">（選填）</span>
            </label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              placeholder="例如：白色圓形藥丸、飯後溫水吞服、不可咬碎"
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
