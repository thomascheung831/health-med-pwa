import { useMemo, useState } from 'react';
import {
  Download,
  FileText,
  HeartPulse,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { AppSettings, BloodPressureRecord, MedLog, Medication } from '../types/health';
import {
  classifyBP,
  exportHealthCSV,
  formatDateTimeHK,
  formatShortDate,
  shiftDateKey,
  toLocalDateKey,
} from '../utils/healthHelpers';
import { DoctorReportModal } from './DoctorReportModal';

type PeriodMode = 'day' | 'week' | 'month';

interface TrendsTabProps {
  bpRecords: BloodPressureRecord[];
  medications: Medication[];
  medLogs: MedLog[];
  settings: AppSettings;
  onAddBP: () => void;
  onEditBP: (record: BloodPressureRecord) => void;
  onDeleteBP: (id: string) => void;
}

export function TrendsTab({
  bpRecords,
  medications,
  medLogs,
  settings,
  onAddBP,
  onEditBP,
  onDeleteBP,
}: TrendsTabProps) {
  const [period, setPeriod] = useState<PeriodMode>('day');
  const [selectedPointId, setSelectedPointId] = useState<string | null>(null);
  const [showReport, setShowReport] = useState(false);

  const daysCount = period === 'day' ? 7 : period === 'week' ? 30 : 90;
  const periodLabel =
    period === 'day' ? '近 7 日（按日）' : period === 'week' ? '近 30 日（按週）' : '近 90 日（按月）';

  const todayKey = toLocalDateKey();
  const startDateKey = shiftDateKey(todayKey, -(daysCount - 1));

  // Filter BP records within selected range
  const filteredBP = useMemo(() => {
    const startTs = new Date(`${startDateKey}T00:00:00`).getTime();
    return [...bpRecords]
      .filter((r) => new Date(r.measuredAt).getTime() >= startTs)
      .sort((a, b) => new Date(a.measuredAt).getTime() - new Date(b.measuredAt).getTime());
  }, [bpRecords, startDateKey]);

  const reversedBP = useMemo(() => [...filteredBP].reverse(), [filteredBP]);

  // Stats
  const stats = useMemo(() => {
    if (filteredBP.length === 0) {
      return { avgSys: 0, avgDia: 0, avgPulse: 0 };
    }
    const sum = filteredBP.reduce(
      (acc, r) => ({
        sys: acc.sys + r.systolic,
        dia: acc.dia + r.diastolic,
        pulse: acc.pulse + r.pulse,
      }),
      { sys: 0, dia: 0, pulse: 0 }
    );
    return {
      avgSys: Math.round(sum.sys / filteredBP.length),
      avgDia: Math.round(sum.dia / filteredBP.length),
      avgPulse: Math.round(sum.pulse / filteredBP.length),
    };
  }, [filteredBP]);

  // Daily medication completion rate for chart (show last 7 days for 'day', 14 for 'week', 30 for 'month')
  const medChartDays = period === 'day' ? 7 : period === 'week' ? 14 : 30;
  const activeMeds = useMemo(() => medications.filter((m) => m.active), [medications]);
  const expectedPerDay = useMemo(
    () => activeMeds.reduce((sum, m) => sum + (m.doseTimes?.length || 1), 0),
    [activeMeds]
  );

  const dailyAdherence = useMemo(() => {
    const items: Array<{ dateKey: string; label: string; taken: number; expected: number; pct: number }> = [];
    for (let i = medChartDays - 1; i >= 0; i--) {
      const dKey = shiftDateKey(todayKey, -i);
      const dayLogs = medLogs.filter((l) => l.date === dKey);
      const uniqueCount = new Set(dayLogs.map((l) => `${l.medicationId}__${l.doseIndex}`)).size;
      const pct = expectedPerDay > 0 ? Math.min(100, Math.round((uniqueCount / expectedPerDay) * 100)) : 0;
      items.push({
        dateKey: dKey,
        label: formatShortDate(dKey),
        taken: uniqueCount,
        expected: expectedPerDay,
        pct,
      });
    }
    return items;
  }, [medChartDays, todayKey, medLogs, expectedPerDay]);

  const avgAdherencePct = useMemo(() => {
    if (dailyAdherence.length === 0 || expectedPerDay === 0) return 0;
    const sum = dailyAdherence.reduce((s, d) => s + d.pct, 0);
    return Math.round(sum / dailyAdherence.length);
  }, [dailyAdherence, expectedPerDay]);

  // SVG BP Chart geometry
  const chartData = filteredBP.slice(-20); // cap at 20 points for crisp mobile readability
  const svgWidth = 600;
  const svgHeight = 250;
  const pad = { top: 22, right: 20, bottom: 36, left: 46 };
  const plotW = svgWidth - pad.left - pad.right;
  const plotH = svgHeight - pad.top - pad.bottom;

  const yMin = 50;
  const yMax = Math.max(
    165,
    ...chartData.map((d) => d.systolic + 10)
  );
  const scaleY = (val: number) =>
    pad.top + plotH - ((val - yMin) / (yMax - yMin)) * plotH;
  const scaleX = (idx: number) =>
    chartData.length <= 1
      ? pad.left + plotW / 2
      : pad.left + (idx / (chartData.length - 1)) * plotW;

  const sysPath = chartData
    .map((d, i) => `${i === 0 ? 'M' : 'L'} ${scaleX(i).toFixed(1)} ${scaleY(d.systolic).toFixed(1)}`)
    .join(' ');
  const diaPath = chartData
    .map((d, i) => `${i === 0 ? 'M' : 'L'} ${scaleX(i).toFixed(1)} ${scaleY(d.diastolic).toFixed(1)}`)
    .join(' ');

  const inspectedRecord =
    chartData.find((d) => d.id === selectedPointId) ?? chartData[chartData.length - 1] ?? null;

  return (
    <div className="space-y-5 pb-6">
      {/* Top Action Buttons */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <button
          type="button"
          onClick={onAddBP}
          className="flex h-15 items-center justify-center gap-2 rounded-2xl bg-rose-600 px-4 text-lg font-extrabold text-white shadow-md hover:bg-rose-700 active:scale-[0.98]"
        >
          <Plus className="w-6 h-6 stroke-[2.5]" />
          記錄血壓
        </button>

        <div className="grid grid-cols-2 sm:col-span-2 gap-3">
          <button
            type="button"
            onClick={() => setShowReport(true)}
            className="flex h-15 items-center justify-center gap-2 rounded-2xl border-2 border-teal-700 bg-teal-50 px-3 font-bold text-teal-900 active:bg-teal-100"
          >
            <FileText className="w-5 h-5 shrink-0" />
            覆診報告
          </button>
          <button
            type="button"
            onClick={() => exportHealthCSV(bpRecords, medLogs, medications)}
            className="flex h-15 items-center justify-center gap-2 rounded-2xl border-2 border-slate-300 bg-white px-3 font-bold text-slate-800 active:bg-slate-100"
          >
            <Download className="w-5 h-5 shrink-0" />
            匯出 CSV
          </button>
        </div>
      </div>

      {/* Period Toggle: 按日 / 按週 / 按月 */}
      <div
        className="grid grid-cols-3 gap-2 rounded-2xl bg-slate-200/80 p-1.5"
        role="tablist"
        aria-label="選擇統計時段"
      >
        {(
          [
            { id: 'day', label: '按日 (7日)' },
            { id: 'week', label: '按週 (30日)' },
            { id: 'month', label: '按月 (90日)' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={period === item.id}
            onClick={() => {
              setPeriod(item.id);
              setSelectedPointId(null);
            }}
            className={`h-12 rounded-xl text-base font-bold transition ${
              period === item.id
                ? 'bg-white text-teal-800 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Summary Stats */}
      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-2xl bg-white p-3.5 shadow-sm border border-slate-200 text-center">
          <p className="text-xs font-bold text-slate-500">平均上/下壓</p>
          <p className="mt-1 text-xl font-extrabold text-slate-900">
            {filteredBP.length ? `${stats.avgSys}/${stats.avgDia}` : '--'}
          </p>
          <p className="text-xs text-slate-400">mmHg</p>
        </div>
        <div className="rounded-2xl bg-white p-3.5 shadow-sm border border-slate-200 text-center">
          <p className="text-xs font-bold text-slate-500">平均脈搏</p>
          <p className="mt-1 text-xl font-extrabold text-slate-900">
            {filteredBP.length ? stats.avgPulse : '--'}
          </p>
          <p className="text-xs text-slate-400">次/分</p>
        </div>
        <div className="rounded-2xl bg-white p-3.5 shadow-sm border border-slate-200 text-center">
          <p className="text-xs font-bold text-slate-500">食藥完成度</p>
          <p className="mt-1 text-xl font-extrabold text-teal-700">{avgAdherencePct}%</p>
          <p className="text-xs text-slate-400">近 {medChartDays} 日</p>
        </div>
      </div>

      {/* Blood Pressure Trend Line Chart */}
      <section className="rounded-3xl bg-white p-4 shadow-sm border border-slate-200">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h3 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
            <HeartPulse className="w-5 h-5 text-rose-600" />
            血壓趨勢圖
          </h3>
          <div className="flex items-center gap-3 text-xs font-bold">
            <span className="flex items-center gap-1.5 text-rose-700">
              <span className="h-3 w-3 rounded-full bg-rose-600 inline-block" />
              上壓
            </span>
            <span className="flex items-center gap-1.5 text-teal-700">
              <span className="h-3 w-3 rounded-full bg-teal-600 inline-block" />
              下壓
            </span>
          </div>
        </div>

        {chartData.length === 0 ? (
          <div className="py-10 text-center text-slate-500">
            此時段暫未有血壓紀錄，請點擊上方「記錄血壓」新增。
          </div>
        ) : (
          <>
            {/* Selected Point Readout */}
            {inspectedRecord && (
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-slate-50 px-3.5 py-2.5 border border-slate-200 text-sm">
                <span className="font-semibold text-slate-600">
                  {formatDateTimeHK(inspectedRecord.measuredAt)}
                </span>
                <div className="flex items-center gap-2">
                  <span className="font-extrabold text-slate-900">
                    上壓 {inspectedRecord.systolic} / 下壓 {inspectedRecord.diastolic}
                  </span>
                  <span className="text-slate-600">脈搏 {inspectedRecord.pulse}</span>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-xs font-bold ${
                      classifyBP(inspectedRecord.systolic, inspectedRecord.diastolic).badgeClass
                    }`}
                  >
                    {classifyBP(inspectedRecord.systolic, inspectedRecord.diastolic).shortLabel}
                  </span>
                </div>
              </div>
            )}

            <div className="w-full overflow-x-auto">
              <svg
                viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                className="w-full h-auto min-w-[320px]"
                role="img"
                aria-label="血壓趨勢折線圖"
              >
                {/* Horizontal grid & reference lines */}
                {[60, 90, 120, 140, 160].map((val) => {
                  if (val > yMax) return null;
                  const y = scaleY(val);
                  const isDanger = val === 140 || val === 90;
                  return (
                    <g key={val}>
                      <line
                        x1={pad.left}
                        y1={y}
                        x2={svgWidth - pad.right}
                        y2={y}
                        stroke={isDanger ? '#FCA5A5' : '#E2E8F0'}
                        strokeWidth={isDanger ? 1.5 : 1}
                        strokeDasharray={isDanger ? '6 4' : undefined}
                      />
                      <text
                        x={pad.left - 8}
                        y={y + 4}
                        textAnchor="end"
                        fontSize="12"
                        fontWeight={isDanger ? '700' : '500'}
                        fill={isDanger ? '#B91C1C' : '#64748B'}
                      >
                        {val}
                      </text>
                    </g>
                  );
                })}

                {/* Lines */}
                {chartData.length > 1 && (
                  <>
                    <path
                      d={sysPath}
                      fill="none"
                      stroke="#E11D48"
                      strokeWidth="3.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    <path
                      d={diaPath}
                      fill="none"
                      stroke="#0F766E"
                      strokeWidth="3.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </>
                )}

                {/* Points & X labels */}
                {chartData.map((d, i) => {
                  const cx = scaleX(i);
                  const cySys = scaleY(d.systolic);
                  const cyDia = scaleY(d.diastolic);
                  const isSelected = inspectedRecord?.id === d.id;
                  const showLabel =
                    chartData.length <= 7 ||
                    i === 0 ||
                    i === chartData.length - 1 ||
                    i % Math.ceil(chartData.length / 5) === 0;

                  return (
                    <g
                      key={d.id}
                      onClick={() => setSelectedPointId(d.id)}
                      className="cursor-pointer"
                    >
                      <circle
                        cx={cx}
                        cy={cySys}
                        r={isSelected ? 8 : 5.5}
                        fill="#E11D48"
                        stroke="#FFFFFF"
                        strokeWidth="2.5"
                      />
                      <circle
                        cx={cx}
                        cy={cyDia}
                        r={isSelected ? 8 : 5.5}
                        fill="#0F766E"
                        stroke="#FFFFFF"
                        strokeWidth="2.5"
                      />
                      {showLabel && (
                        <text
                          x={cx}
                          y={svgHeight - 10}
                          textAnchor="middle"
                          fontSize="12"
                          fill="#475569"
                          fontWeight="600"
                        >
                          {formatShortDate(toLocalDateKey(new Date(d.measuredAt)))}
                        </text>
                      )}
                    </g>
                  );
                })}
              </svg>
            </div>
            <p className="mt-1 text-xs text-slate-500 text-center">
              紅色虛線為高血壓警戒線（上壓 140 / 下壓 90）· 點擊圖上圓點可查看詳細數值
            </p>
          </>
        )}
      </section>

      {/* Daily Medication Completion Bar Chart */}
      <section className="rounded-3xl bg-white p-4 shadow-sm border border-slate-200">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-extrabold text-slate-900">每日食藥完成度</h3>
          <span className="text-xs font-bold text-slate-500">近 {medChartDays} 日</span>
        </div>

        {expectedPerDay === 0 ? (
          <p className="py-6 text-center text-slate-500 text-sm">尚未設定常規藥物。</p>
        ) : (
          <div className="flex items-end gap-1.5 h-36 pt-4">
            {dailyAdherence.map((d, idx) => {
              const barColor =
                d.pct === 100
                  ? 'bg-emerald-500'
                  : d.pct > 0
                    ? 'bg-amber-400'
                    : 'bg-slate-200';
              const showLabel =
                dailyAdherence.length <= 7 ||
                idx === 0 ||
                idx === dailyAdherence.length - 1 ||
                idx % Math.ceil(dailyAdherence.length / 6) === 0;
              return (
                <div
                  key={d.dateKey}
                  className="flex-1 flex flex-col items-center justify-end h-full"
                  title={`${d.label}：已食 ${d.taken}/${d.expected} 次 (${d.pct}%)`}
                >
                  {dailyAdherence.length <= 7 && (
                    <span className="text-[11px] font-bold text-slate-600 mb-1">
                      {d.pct}%
                    </span>
                  )}
                  <div className="w-full max-w-[34px] flex-1 flex items-end rounded-t-lg bg-slate-100 overflow-hidden">
                    <div
                      className={`w-full rounded-t-lg transition-all ${barColor}`}
                      style={{ height: `${Math.max(d.pct, 6)}%` }}
                    />
                  </div>
                  <span className="mt-1.5 text-[11px] font-semibold text-slate-500 h-4">
                    {showLabel ? d.label : ''}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Blood Pressure History List */}
      <section className="space-y-3">
        <h3 className="text-lg font-extrabold text-slate-900 px-1">
          血壓歷史紀錄（{reversedBP.length} 筆）
        </h3>

        {reversedBP.length === 0 ? (
          <div className="rounded-3xl bg-white p-6 text-center text-slate-500 border border-slate-200">
            此時段未有紀錄。
          </div>
        ) : (
          reversedBP.map((r) => {
            const st = classifyBP(r.systolic, r.diastolic);
            return (
              <div
                key={r.id}
                className={`rounded-2xl border-2 bg-white p-4 shadow-xs ${st.cardBorderClass}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${st.badgeClass}`}
                      >
                        {st.label}
                      </span>
                      <span className="text-sm font-semibold text-slate-500">
                        {formatDateTimeHK(r.measuredAt)}
                      </span>
                      {r.arm && (
                        <span className="text-xs font-semibold text-slate-500">
                          · {r.arm === 'left' ? '左手' : '右手'}
                        </span>
                      )}
                    </div>

                    <div className="mt-2 flex items-baseline gap-4">
                      <div>
                        <span className="text-xs text-slate-500 block">上壓 / 下壓</span>
                        <span className="text-2xl font-extrabold text-slate-900">
                          {r.systolic} / {r.diastolic}
                        </span>
                        <span className="text-xs text-slate-500 ml-1">mmHg</span>
                      </div>
                      <div>
                        <span className="text-xs text-slate-500 block">脈搏</span>
                        <span className="text-xl font-bold text-slate-800">{r.pulse}</span>
                        <span className="text-xs text-slate-500 ml-1">次/分</span>
                      </div>
                    </div>

                    {r.note && (
                      <p className="mt-2 text-sm text-slate-600 bg-slate-50 rounded-xl px-3 py-1.5">
                        備註：{r.note}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-col gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onEditBP(r)}
                      className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-700 active:bg-slate-200"
                      aria-label="修改紀錄"
                    >
                      <Pencil className="w-5 h-5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm('確定要刪除呢筆血壓紀錄？')) {
                          onDeleteBP(r.id);
                        }
                      }}
                      className="flex h-11 w-11 items-center justify-center rounded-xl bg-red-50 text-red-700 active:bg-red-100"
                      aria-label="刪除紀錄"
                    >
                      <Trash2 className="w-5 h-5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </section>

      {/* Doctor Visit Summary Report Modal */}
      {showReport && (
        <DoctorReportModal
          rangeLabel={periodLabel}
          bpRecords={filteredBP}
          allBPRecords={bpRecords}
          medications={medications}
          medLogs={medLogs}
          adherencePct={avgAdherencePct}
          settings={settings}
          onClose={() => setShowReport(false)}
        />
      )}
    </div>
  );
}
