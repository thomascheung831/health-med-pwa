import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  HeartPulse,
  Image as ImageIcon,
  Loader2,
  Minus,
  Plus,
  X,
} from 'lucide-react';
import { BloodPressureRecord } from '../types/health';
import {
  classifyBP,
  compressImageFile,
  generateId,
  toDateTimeLocalInput,
} from '../utils/healthHelpers';
import { scanBPMonitorWithLocalOCR } from '../utils/labelScanner';

interface BPEntryModalProps {
  initialRecord?: BloodPressureRecord | null;
  onSave: (record: BloodPressureRecord) => void;
  onClose: () => void;
}

export function BPEntryModal({ initialRecord, onSave, onClose }: BPEntryModalProps) {
  const [systolic, setSystolic] = useState<string>(
    initialRecord ? String(initialRecord.systolic) : '125'
  );
  const [diastolic, setDiastolic] = useState<string>(
    initialRecord ? String(initialRecord.diastolic) : '78'
  );
  const [pulse, setPulse] = useState<string>(
    initialRecord ? String(initialRecord.pulse) : '70'
  );
  const [measuredAt, setMeasuredAt] = useState<string>(
    initialRecord
      ? toDateTimeLocalInput(new Date(initialRecord.measuredAt))
      : toDateTimeLocalInput(new Date())
  );
  const [arm, setArm] = useState<'left' | 'right'>(initialRecord?.arm ?? 'left');
  const [note, setNote] = useState<string>(initialRecord?.note ?? '');
  const [error, setError] = useState<string>('');

  // Local OCR for BP monitor screen
  const [monitorPhoto, setMonitorPhoto] = useState<string | undefined>(undefined);
  const [isScanning, setIsScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState(0);
  const [scanMessage, setScanMessage] = useState('');
  const [rawOcrText, setRawOcrText] = useState('');
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const handleMonitorPhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setScanMessage('');
    setRawOcrText('');
    setIsScanning(true);
    setScanProgress(5);
    try {
      const compressed = await compressImageFile(file, 1100, 0.86);
      setMonitorPhoto(compressed);
      const res = await scanBPMonitorWithLocalOCR(compressed, setScanProgress);
      if (res.rawText) setRawOcrText(res.rawText);

      const filled: string[] = [];
      if (res.systolic) {
        setSystolic(String(res.systolic));
        filled.push(`上壓 ${res.systolic}`);
      }
      if (res.diastolic) {
        setDiastolic(String(res.diastolic));
        filled.push(`下壓 ${res.diastolic}`);
      }
      if (res.pulse) {
        setPulse(String(res.pulse));
        filled.push(`脈搏 ${res.pulse}`);
      }

      if (filled.length > 0) {
        setScanMessage(
          `已自動讀取：${filled.join('、')}！請核對血壓計螢幕數字無誤再按儲存。`
        );
      } else {
        setScanMessage(
          '未能自動讀出血壓計數字（部分液晶螢幕反光或數字較斜時易受影響），請確保螢幕正面無反光再試，或直接用手調整下方數值。'
        );
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : '辨識失敗，請稍後再試或直接手動輸入數值。'
      );
    } finally {
      setIsScanning(false);
      setScanProgress(0);
      e.target.value = '';
    }
  };

  const sysNum = Number(systolic);
  const diaNum = Number(diastolic);
  const pulseNum = Number(pulse);
  const isValidPreview =
    !Number.isNaN(sysNum) &&
    !Number.isNaN(diaNum) &&
    sysNum >= 50 &&
    sysNum <= 260 &&
    diaNum >= 30 &&
    diaNum <= 180;

  const status = isValidPreview ? classifyBP(sysNum, diaNum) : null;

  const adjustVal = (
    current: string,
    setter: (v: string) => void,
    delta: number,
    min: number,
    max: number
  ) => {
    const n = Number(current) || min;
    const next = Math.min(max, Math.max(min, n + delta));
    setter(String(next));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!sysNum || sysNum < 50 || sysNum > 260) {
      setError('請輸入有效嘅上壓數值（50 – 260）');
      return;
    }
    if (!diaNum || diaNum < 30 || diaNum > 180) {
      setError('請輸入有效嘅下壓數值（30 – 180）');
      return;
    }
    if (!pulseNum || pulseNum < 30 || pulseNum > 220) {
      setError('請輸入有效嘅脈搏數值（30 – 220）');
      return;
    }
    setError('');
    const record: BloodPressureRecord = {
      id: initialRecord?.id ?? generateId('bp'),
      systolic: Math.round(sysNum),
      diastolic: Math.round(diaNum),
      pulse: Math.round(pulseNum),
      measuredAt: new Date(measuredAt).toISOString(),
      arm,
      note: note.trim() || undefined,
    };
    onSave(record);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/60 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="記錄血壓與脈搏"
    >
      <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white shadow-2xl border border-slate-200">
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between bg-teal-700 px-5 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <HeartPulse className="w-7 h-7" />
            <h2 className="text-xl font-bold">
              {initialRecord ? '修改血壓紀錄' : '快速記錄血壓'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-11 w-11 items-center justify-center rounded-full bg-white/15 hover:bg-white/25 active:scale-95"
            aria-label="關閉"
          >
            <X className="w-6 h-6" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-5">
          {/* Snap BP Monitor Screen to Auto-Fill (Free Local OCR) */}
          <div className="rounded-2xl border-2 border-teal-200 bg-teal-50/70 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-extrabold text-teal-950">
                📷 影血壓計螢幕自動讀數（免費離線）
              </p>
              {monitorPhoto && (
                <img
                  src={monitorPhoto}
                  alt="血壓計螢幕預覽"
                  className="h-11 w-11 rounded-lg object-cover border border-teal-300 shrink-0"
                />
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isScanning}
                onClick={() => cameraInputRef.current?.click()}
                className="flex h-12 items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-3 text-sm font-bold text-white shadow-xs active:bg-teal-800 disabled:opacity-60"
              >
                {isScanning ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    讀數中 {scanProgress}%
                  </>
                ) : (
                  <>
                    <Camera className="w-4 h-4" />
                    即時影血壓計
                  </>
                )}
              </button>
              <button
                type="button"
                disabled={isScanning}
                onClick={() => galleryInputRef.current?.click()}
                className="flex h-12 items-center justify-center gap-1.5 rounded-xl border-2 border-teal-700 bg-white px-3 text-sm font-bold text-teal-900 active:bg-teal-100 disabled:opacity-60"
              >
                <ImageIcon className="w-4 h-4" />
                從相簿揀選
              </button>
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleMonitorPhotoChange}
                className="hidden"
              />
              <input
                ref={galleryInputRef}
                type="file"
                accept="image/*"
                onChange={handleMonitorPhotoChange}
                className="hidden"
              />
            </div>

            {scanMessage && (
              <p className="rounded-xl border border-teal-300 bg-white px-3 py-2 text-xs font-bold text-teal-950 leading-relaxed">
                {scanMessage}
              </p>
            )}

            {rawOcrText && (
              <details className="text-xs text-slate-600">
                <summary className="cursor-pointer font-bold text-teal-800">
                  查看辨識出嘅原始文字
                </summary>
                <pre className="mt-1 max-h-24 overflow-y-auto whitespace-pre-wrap rounded-xl bg-white p-2 border border-slate-200 text-[11px]">
                  {rawOcrText}
                </pre>
              </details>
            )}
          </div>

          {/* Live Health Indicator */}
          {status && (
            <div
              className={`rounded-2xl border-2 p-4 ${status.cardBgClass} ${status.cardBorderClass}`}
            >
              <div className="flex items-center gap-2 font-bold text-lg">
                {status.level === 'normal' ? (
                  <CheckCircle2 className={`w-6 h-6 shrink-0 ${status.textClass}`} />
                ) : (
                  <AlertTriangle className={`w-6 h-6 shrink-0 ${status.textClass}`} />
                )}
                <span className={status.textClass}>{status.label}</span>
                <span className="ml-auto text-base font-semibold text-slate-700">
                  {sysNum} / {diaNum} mmHg
                </span>
              </div>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-800">{status.advice}</p>
            </div>
          )}

          {/* Systolic (上壓) */}
          <div>
            <label className="block font-bold text-slate-800 mb-2">
              上壓（收縮壓）<span className="text-sm font-normal text-slate-500 ml-1">mmHg</span>
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => adjustVal(systolic, setSystolic, -5, 50, 260)}
                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border-2 border-slate-300 bg-slate-100 font-bold text-slate-800 active:bg-slate-200"
                aria-label="上壓減 5"
              >
                <Minus className="w-5 h-5" />
              </button>
              <input
                type="number"
                inputMode="numeric"
                value={systolic}
                onChange={(e) => setSystolic(e.target.value)}
                className="h-14 w-full rounded-2xl border-2 border-slate-300 bg-white px-4 text-center text-2xl font-bold text-slate-900 focus:border-teal-600 focus:outline-none"
                placeholder="120"
                required
              />
              <button
                type="button"
                onClick={() => adjustVal(systolic, setSystolic, 5, 50, 260)}
                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border-2 border-slate-300 bg-slate-100 font-bold text-slate-800 active:bg-slate-200"
                aria-label="上壓加 5"
              >
                <Plus className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Diastolic (下壓) */}
          <div>
            <label className="block font-bold text-slate-800 mb-2">
              下壓（舒張壓）<span className="text-sm font-normal text-slate-500 ml-1">mmHg</span>
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => adjustVal(diastolic, setDiastolic, -5, 30, 180)}
                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border-2 border-slate-300 bg-slate-100 font-bold text-slate-800 active:bg-slate-200"
                aria-label="下壓減 5"
              >
                <Minus className="w-5 h-5" />
              </button>
              <input
                type="number"
                inputMode="numeric"
                value={diastolic}
                onChange={(e) => setDiastolic(e.target.value)}
                className="h-14 w-full rounded-2xl border-2 border-slate-300 bg-white px-4 text-center text-2xl font-bold text-slate-900 focus:border-teal-600 focus:outline-none"
                placeholder="80"
                required
              />
              <button
                type="button"
                onClick={() => adjustVal(diastolic, setDiastolic, 5, 30, 180)}
                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border-2 border-slate-300 bg-slate-100 font-bold text-slate-800 active:bg-slate-200"
                aria-label="下壓加 5"
              >
                <Plus className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Pulse (脈搏) */}
          <div>
            <label className="block font-bold text-slate-800 mb-2">
              脈搏（心率）<span className="text-sm font-normal text-slate-500 ml-1">次 / 分鐘</span>
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => adjustVal(pulse, setPulse, -2, 30, 220)}
                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border-2 border-slate-300 bg-slate-100 font-bold text-slate-800 active:bg-slate-200"
                aria-label="脈搏減 2"
              >
                <Minus className="w-5 h-5" />
              </button>
              <input
                type="number"
                inputMode="numeric"
                value={pulse}
                onChange={(e) => setPulse(e.target.value)}
                className="h-14 w-full rounded-2xl border-2 border-slate-300 bg-white px-4 text-center text-2xl font-bold text-slate-900 focus:border-teal-600 focus:outline-none"
                placeholder="70"
                required
              />
              <button
                type="button"
                onClick={() => adjustVal(pulse, setPulse, 2, 30, 220)}
                className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border-2 border-slate-300 bg-slate-100 font-bold text-slate-800 active:bg-slate-200"
                aria-label="脈搏加 2"
              >
                <Plus className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Date/Time & Arm */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-bold text-slate-800 mb-1.5">量度時間</label>
              <input
                type="datetime-local"
                value={measuredAt}
                onChange={(e) => setMeasuredAt(e.target.value)}
                className="h-13 w-full rounded-2xl border-2 border-slate-300 bg-white px-3 text-base font-medium text-slate-900 focus:border-teal-600 focus:outline-none"
                required
              />
            </div>
            <div>
              <label className="block font-bold text-slate-800 mb-1.5">量度手臂</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setArm('left')}
                  className={`h-13 rounded-2xl border-2 font-bold transition ${
                    arm === 'left'
                      ? 'border-teal-600 bg-teal-50 text-teal-900'
                      : 'border-slate-300 bg-white text-slate-600'
                  }`}
                >
                  左手
                </button>
                <button
                  type="button"
                  onClick={() => setArm('right')}
                  className={`h-13 rounded-2xl border-2 font-bold transition ${
                    arm === 'right'
                      ? 'border-teal-600 bg-teal-50 text-teal-900'
                      : 'border-slate-300 bg-white text-slate-600'
                  }`}
                >
                  右手
                </button>
              </div>
            </div>
          </div>

          {/* Note */}
          <div>
            <label className="block font-bold text-slate-800 mb-1.5">
              備註 <span className="text-sm font-normal text-slate-500">（選填，如：起身後、頭暈）</span>
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="例如：早餐前靜坐 5 分鐘後量度"
              className="h-13 w-full rounded-2xl border-2 border-slate-300 bg-white px-4 text-base text-slate-900 focus:border-teal-600 focus:outline-none"
            />
          </div>

          {error && (
            <p className="rounded-xl bg-red-50 border border-red-300 px-4 py-3 text-red-800 font-semibold">
              {error}
            </p>
          )}

          {/* Submit Buttons */}
          <div className="flex gap-3 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="h-14 flex-1 rounded-2xl border-2 border-slate-300 bg-white font-bold text-slate-700 active:bg-slate-100"
            >
              取消
            </button>
            <button
              type="submit"
              className="h-14 flex-[2] rounded-2xl bg-teal-700 font-bold text-white shadow-md hover:bg-teal-800 active:scale-[0.99]"
            >
              儲存血壓紀錄
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
