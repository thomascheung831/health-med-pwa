import { useState } from 'react';
import { Printer, Share2, X, Pill } from 'lucide-react';
import {
  AppSettings,
  BloodPressureRecord,
  Medication,
} from '../types/health';
import {
  classifyBP,
  formatDateHK,
  formatDateTimeHK,
  toLocalDateKey,
} from '../utils/healthHelpers';
import { exportBloodPressurePDF } from '../utils/pdfExporter';

interface DoctorReportModalProps {
  rangeLabel: string;
  bpRecords: BloodPressureRecord[];
  medications: Medication[];
  settings: AppSettings;
  onClose: () => void;
}

export function DoctorReportModal({
  rangeLabel,
  bpRecords,
  medications,
  settings,
  onClose,
}: DoctorReportModalProps) {
  const [exporting, setExporting] = useState(false);
  const activeMeds = medications.filter((m) => m.active);
  const sortedBP = [...bpRecords].sort(
    (a, b) => new Date(b.measuredAt).getTime() - new Date(a.measuredAt).getTime()
  );

  const avgSys = sortedBP.length
    ? Math.round(sortedBP.reduce((s, r) => s + r.systolic, 0) / sortedBP.length)
    : 0;
  const avgDia = sortedBP.length
    ? Math.round(sortedBP.reduce((s, r) => s + r.diastolic, 0) / sortedBP.length)
    : 0;
  const avgPulse = sortedBP.length
    ? Math.round(sortedBP.reduce((s, r) => s + r.pulse, 0) / sortedBP.length)
    : 0;
  const maxSys = sortedBP.length ? Math.max(...sortedBP.map((r) => r.systolic)) : 0;
  const minSys = sortedBP.length ? Math.min(...sortedBP.map((r) => r.systolic)) : 0;
  const highCount = sortedBP.filter((r) => r.systolic >= 140 || r.diastolic >= 90).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-2 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="血壓數據"
    >
      <div className="print-report-container w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-3xl bg-white shadow-2xl border border-slate-200">
        {/* Sticky Action Bar (hidden when printing) */}
        <div className="no-print sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 bg-teal-800 px-4 py-3 text-white">
          <h2 className="text-lg font-bold">血壓數據（可分享 PDF 或列印）</h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={exporting}
              onClick={async () => {
                setExporting(true);
                try {
                  await exportBloodPressurePDF({
                    rangeLabel,
                    bpRecords,
                    medications,
                    settings,
                  });
                } finally {
                  setExporting(false);
                }
              }}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-emerald-500 px-3 text-sm font-bold text-white hover:bg-emerald-600 disabled:opacity-60"
            >
              <Share2 className="w-4 h-4" />
              {exporting ? '製作中...' : '分享 PDF'}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-white/15 px-3 text-sm font-bold hover:bg-white/25"
            >
              <Printer className="w-4 h-4" />
              列印
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 hover:bg-white/25"
              aria-label="關閉"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable Report Body */}
        <div className="p-5 sm:p-6 space-y-6 text-slate-900">
          {/* Report Header */}
          <div className="border-b-2 border-teal-700 pb-4 flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-teal-700">
                安心健康簿 · 血壓數據報告
              </p>
              <h1 className="text-2xl font-extrabold text-slate-900 mt-0.5">
                {settings.userName ? `${settings.userName} 嘅血壓數據` : '個人血壓數據摘要'}
              </h1>
            </div>
            <div className="text-sm text-slate-600 text-right">
              <p>統計時段：<span className="font-bold text-slate-900">{rangeLabel}</span></p>
              <p>報告日期：{formatDateHK(toLocalDateKey())}</p>
            </div>
          </div>

          {/* Summary KPI Grid */}
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
              <p className="text-xs font-semibold text-slate-500">平均血壓</p>
              <p className="text-xl font-extrabold text-slate-900 mt-1">
                {sortedBP.length ? `${avgSys}/${avgDia}` : '--'}
              </p>
              <p className="text-xs text-slate-500">mmHg</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
              <p className="text-xs font-semibold text-slate-500">平均脈搏</p>
              <p className="text-xl font-extrabold text-slate-900 mt-1">
                {sortedBP.length ? avgPulse : '--'}
              </p>
              <p className="text-xs text-slate-500">次 / 分鐘</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3">
              <p className="text-xs font-semibold text-slate-500">上壓範圍 / 過高次數</p>
              <p className="text-xl font-extrabold text-slate-900 mt-1">
                {sortedBP.length ? `${minSys}–${maxSys}` : '--'}
              </p>
              <p className={`text-xs font-bold ${highCount > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                過高警示：{highCount} 次
              </p>
            </div>
          </div>

          {/* Current Medications */}
          <div>
            <h3 className="text-lg font-extrabold text-slate-900 mb-2.5">現正服用常規藥物（{activeMeds.length} 種）</h3>
            {activeMeds.length === 0 ? (
              <p className="text-sm text-slate-500">暫未設定常規藥物。</p>
            ) : (
              <div className="divide-y divide-slate-200 rounded-2xl border border-slate-200 overflow-hidden">
                {activeMeds.map((m) => (
                  <div key={m.id} className="flex items-center gap-3 p-3 bg-white">
                    {m.photoDataUrl ? (
                      <img
                        src={m.photoDataUrl}
                        alt={m.name}
                        className="h-12 w-12 rounded-xl object-cover border border-slate-200 shrink-0"
                      />
                    ) : (
                      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-teal-700 shrink-0">
                        <Pill className="w-6 h-6" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-slate-900">
                        {m.name}
                        {m.officialName && m.officialName !== m.name && (
                          <span className="ml-2 text-sm font-medium text-slate-600">
                            （{m.officialName}）
                          </span>
                        )}
                      </p>
                      <p className="text-sm text-slate-700">
                        劑量：{m.dosage} · 每日 {m.timesPerDay} 次（{m.doseTimes.join('、')}）
                      </p>
                      {m.notes && <p className="text-xs text-slate-500">{m.notes}</p>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Recent BP Table */}
          <div>
            <h3 className="text-lg font-extrabold text-slate-900 mb-2.5">
              期內血壓與脈搏紀錄（共 {sortedBP.length} 筆）
            </h3>
            {sortedBP.length === 0 ? (
              <p className="text-sm text-slate-500">此時段暫無血壓紀錄。</p>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-slate-200">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-100 text-slate-700">
                    <tr>
                      <th className="px-3 py-2.5 font-bold">日期時間</th>
                      <th className="px-3 py-2.5 font-bold">上壓/下壓</th>
                      <th className="px-3 py-2.5 font-bold">脈搏</th>
                      <th className="px-3 py-2.5 font-bold">狀態</th>
                      <th className="px-3 py-2.5 font-bold">備註</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {sortedBP.slice(0, 30).map((r) => {
                      const st = classifyBP(r.systolic, r.diastolic);
                      return (
                        <tr key={r.id} className="bg-white">
                          <td className="px-3 py-2 whitespace-nowrap font-medium">
                            {formatDateTimeHK(r.measuredAt)}
                          </td>
                          <td className="px-3 py-2 font-extrabold whitespace-nowrap">
                            {r.systolic} / {r.diastolic}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">{r.pulse}</td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <span
                              className={`inline-block rounded-full border px-2 py-0.5 text-xs font-bold ${st.badgeClass}`}
                            >
                              {st.shortLabel}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-slate-600">{r.note || '—'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <p className="text-xs text-slate-500 pt-2 border-t border-slate-200">
            * 本報告數據由家用血壓計及個人紀錄彙整，僅供覆診時向醫生參考。
          </p>
        </div>
      </div>
    </div>
  );
}
