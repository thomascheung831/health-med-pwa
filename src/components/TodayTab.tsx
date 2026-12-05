import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Layers,
  PackagePlus,
  Pencil,
  Pill,
  Plus,
  RotateCcw,
  StopCircle,
  X,
} from 'lucide-react';
import { MedLog, Medication } from '../types/health';
import {
  EffectiveDoseSlot,
  MedStockInfo,
  formatDateHK,
  formatTimeHHMM,
  getClockPeriodLabel,
  getEffectiveDoseSchedule,
  getMedStartDate,
  getMedicationStockInfo,
  shiftDateKey,
  toLocalDateKey,
} from '../utils/healthHelpers';
import { MedicationFormModal } from './MedicationFormModal';
import { MonthCalendar } from './MonthCalendar';

export interface DoseTarget {
  medicationId: string;
  doseIndex: number;
  scheduledTime: string;
}

type MedViewMode = 'byTime' | 'byMed';

interface TodayTabProps {
  medications: Medication[];
  medLogs: MedLog[];
  onToggleMedLog: (
    medId: string,
    doseIndex: number,
    scheduledTime: string,
    dateKey: string,
    customTimeHHMM?: string
  ) => void;
  onCheckInTimeGroup: (doses: DoseTarget[], dateKey: string) => void;
  onUpdateMedLogTime: (log: MedLog, newTimeHHMM: string) => void;
  onSaveMedication: (med: Medication) => void;
}

export function TodayTab({
  medications,
  medLogs,
  onToggleMedLog,
  onCheckInTimeGroup,
  onUpdateMedLogTime,
  onSaveMedication,
}: TodayTabProps) {
  const todayKey = toLocalDateKey();
  const [selectedDate, setSelectedDate] = useState<string>(todayKey);
  const [showCalendar, setShowCalendar] = useState(false);
  const [viewMode, setViewMode] = useState<MedViewMode>('byTime');
  const [expandedMedIds, setExpandedMedIds] = useState<Record<string, boolean>>({});
  const [previewPhoto, setPreviewPhoto] = useState<{
    pillSrc?: string;
    labelSrc?: string;
    activeView: 'pill' | 'label';
    title: string;
    dosage: string;
  } | null>(null);
  const [showMedForm, setShowMedForm] = useState(false);
  const [editingMed, setEditingMed] = useState<Medication | null>(null);
  const [editingTimeTarget, setEditingTimeTarget] = useState<{
    med: Medication;
    doseIndex: number;
    scheduledTime: string;
    existingLog?: MedLog;
    timeValue: string;
  } | null>(null);
  const [refillTarget, setRefillTarget] = useState<{
    med: Medication;
    remaining: number;
    addedQty: string;
  } | null>(null);

  const isToday = selectedDate === todayKey;
  const isFuture = selectedDate > todayKey;
  const activeMeds = useMemo(() => medications.filter((m) => m.active), [medications]);

  // Earliest allowed date: cannot navigate earlier than first medication registration date
  const earliestAllowedDate = useMemo(() => {
    const candidates: string[] = [todayKey];
    for (const m of medications) {
      candidates.push(getMedStartDate(m));
    }
    for (const l of medLogs) {
      if (l.date) candidates.push(l.date);
    }
    candidates.sort();
    return candidates[0] || todayKey;
  }, [medications, medLogs, todayKey]);

  const canGoPrev = selectedDate > earliestAllowedDate;
  const maxFutureDate = shiftDateKey(todayKey, 30);
  const canGoNext = selectedDate < maxFutureDate;

  const logsForSelectedDate = useMemo(
    () => medLogs.filter((l) => l.date === selectedDate),
    [medLogs, selectedDate]
  );

  // Stock info map for all active meds
  const stockMap = useMemo(() => {
    const map = new Map<string, MedStockInfo>();
    for (const med of activeMeds) {
      const info = getMedicationStockInfo(med, medLogs);
      if (info) map.set(med.id, info);
    }
    return map;
  }, [activeMeds, medLogs]);

  const lowStockAlerts = useMemo(() => {
    return activeMeds
      .map((med) => ({ med, stock: stockMap.get(med.id) }))
      .filter((x): x is { med: Medication; stock: MedStockInfo } =>
        Boolean(x.stock && (x.stock.status === 'low' || x.stock.status === 'empty'))
      );
  }, [activeMeds, stockMap]);

  // Per-medication effective schedules for selectedDate (respecting startDate, midnight wrap & remaining stock!)
  const medSchedules = useMemo(() => {
    return activeMeds
      .map((med) => {
        const stock = stockMap.get(med.id) ?? null;
        const doses = getEffectiveDoseSchedule(med, logsForSelectedDate, selectedDate, stock);
        const takenCount = doses.filter((d) => Boolean(d.log)).length;
        const nextUntaken = doses.find((d) => !d.log) ?? null;
        const hasRescheduled = doses.some((d) => !d.log && d.isRescheduled);
        return {
          med,
          doses,
          takenCount,
          totalCount: doses.length,
          allTaken: doses.length > 0 && takenCount === doses.length,
          nextUntaken,
          hasRescheduled,
          stock,
        };
      })
      .filter((m) => m.doses.length > 0);
  }, [activeMeds, logsForSelectedDate, selectedDate, stockMap]);

  // Chronological time groups (grouped by effectiveTime + isNextDay)
  const timeGroups = useMemo(() => {
    const groupMap = new Map<
      string,
      {
        sortKey: number;
        timeStr: string;
        isNextDay: boolean;
        items: Array<{ med: Medication; slot: EffectiveDoseSlot }>;
      }
    >();

    for (const { med, doses } of medSchedules) {
      for (const slot of doses) {
        const groupKey = `${slot.isNextDay ? '1' : '0'}__${slot.effectiveTime}`;
        const existing = groupMap.get(groupKey);
        if (existing) {
          existing.items.push({ med, slot });
        } else {
          groupMap.set(groupKey, {
            sortKey: slot.effectiveMinutes,
            timeStr: slot.effectiveTime,
            isNextDay: slot.isNextDay,
            items: [{ med, slot }],
          });
        }
      }
    }

    return Array.from(groupMap.values())
      .sort((a, b) => a.sortKey - b.sortKey)
      .map((g) => {
        const untakenItems = g.items.filter((item) => !item.slot.log);
        return {
          ...g,
          periodMeta: getClockPeriodLabel(g.timeStr),
          untakenItems,
          allTaken: g.items.length > 0 && untakenItems.length === 0,
        };
      });
  }, [medSchedules]);

  const totalScheduled = medSchedules.reduce((sum, m) => sum + m.totalCount, 0);
  const totalTaken = medSchedules.reduce((sum, m) => sum + m.takenCount, 0);
  const progressPct = totalScheduled > 0 ? Math.round((totalTaken / totalScheduled) * 100) : 0;

  // Due / overdue time groups for today (using effective rescheduled time!)
  const dueGroupsToday = useMemo(() => {
    if (!isToday) return [];
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    return timeGroups.filter((g) => {
      if (g.untakenItems.length === 0 || g.isNextDay) return false;
      return nowMin >= g.sortKey - 15;
    });
  }, [isToday, timeGroups]);

  const toggleMedExpanded = (medId: string) => {
    setExpandedMedIds((prev) => ({ ...prev, [medId]: !prev[medId] }));
  };

  const allExpanded =
    activeMeds.length > 0 && activeMeds.every((m) => Boolean(expandedMedIds[m.id]));

  const handleToggleExpandAll = () => {
    const nextState = !allExpanded;
    const map: Record<string, boolean> = {};
    for (const m of activeMeds) {
      map[m.id] = nextState;
    }
    setExpandedMedIds(map);
  };

  const openTimeEditor = (
    med: Medication,
    doseIndex: number,
    scheduledTime: string,
    existingLog?: MedLog
  ) => {
    const defaultHHMM = existingLog ? formatTimeHHMM(existingLog.takenAt) : scheduledTime;
    setEditingTimeTarget({ med, doseIndex, scheduledTime, existingLog, timeValue: defaultHHMM });
  };

  const handleSaveCustomTime = () => {
    if (!editingTimeTarget) return;
    if (editingTimeTarget.existingLog) {
      onUpdateMedLogTime(editingTimeTarget.existingLog, editingTimeTarget.timeValue);
    } else {
      onToggleMedLog(
        editingTimeTarget.med.id,
        editingTimeTarget.doseIndex,
        editingTimeTarget.scheduledTime,
        selectedDate,
        editingTimeTarget.timeValue
      );
    }
    setEditingTimeTarget(null);
  };

  return (
    <div className="space-y-5 pb-6">
      {/* Date Navigation Bar */}
      <div className="flex items-center justify-between rounded-2xl bg-white p-3 shadow-sm border border-slate-200">
        <button
          type="button"
          onClick={() => canGoPrev && setSelectedDate((d) => shiftDateKey(d, -1))}
          disabled={!canGoPrev}
          className={`flex h-12 w-12 items-center justify-center rounded-xl ${
            !canGoPrev
              ? 'bg-slate-50 text-slate-300 cursor-not-allowed'
              : 'bg-slate-100 text-slate-800 active:bg-slate-200'
          }`}
          aria-label="前一日"
        >
          <ChevronLeft className="w-7 h-7" />
        </button>

        <div className="text-center flex-1 px-2">
          <button
            type="button"
            onClick={() => setShowCalendar((v) => !v)}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-1.5 hover:bg-slate-100 active:bg-slate-200 transition"
            aria-expanded={showCalendar}
            aria-label="展開或收起月曆"
          >
            <Calendar className="w-5 h-5 text-teal-700 shrink-0" />
            <span className="text-lg font-bold text-slate-900">
              {isToday ? '今日' : isFuture ? '未來排程' : '補登 / 查看'} · {formatDateHK(selectedDate)}
            </span>
          </button>
          <div className="mt-1 flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => setShowCalendar((v) => !v)}
              className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-0.5 text-xs font-bold text-slate-700"
            >
              {showCalendar ? '收起月曆' : '打開月曆查看過往紀錄'}
            </button>
            {!isToday && (
              <button
                type="button"
                onClick={() => setSelectedDate(todayKey)}
                className="inline-flex items-center gap-1 rounded-full bg-teal-100 px-3 py-0.5 text-xs font-bold text-teal-800"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                返回今日
              </button>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => canGoNext && setSelectedDate((d) => shiftDateKey(d, 1))}
          disabled={!canGoNext}
          className={`flex h-12 w-12 items-center justify-center rounded-xl ${
            !canGoNext
              ? 'bg-slate-50 text-slate-300 cursor-not-allowed'
              : 'bg-slate-100 text-slate-800 active:bg-slate-200'
          }`}
          aria-label="後一日"
        >
          <ChevronRight className="w-7 h-7" />
        </button>
      </div>

      {/* Expandable Monthly Calendar */}
      {showCalendar && (
        <MonthCalendar
          selectedDate={selectedDate}
          earliestDate={earliestAllowedDate}
          maxFutureDate={maxFutureDate}
          medications={medications}
          medLogs={medLogs}
          onSelectDate={(d) => setSelectedDate(d)}
          onClose={() => setShowCalendar(false)}
        />
      )}

      {/* Low-Stock / Run-Out Refill or Discontinue Alerts */}
      {lowStockAlerts.length > 0 && (
        <div className="space-y-3">
          {lowStockAlerts.map(({ med, stock }) => {
            const isEmpty = stock.status === 'empty';
            return (
              <div
                key={med.id}
                className={`rounded-3xl border-2 p-4 shadow-sm space-y-3 ${
                  isEmpty
                    ? 'border-red-400 bg-red-50'
                    : 'border-amber-400 bg-amber-50'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white ${
                      isEmpty ? 'bg-red-600' : 'bg-amber-500'
                    }`}
                  >
                    <AlertTriangle className="w-6 h-6" />
                  </div>
                  <div className="flex-1">
                    <p
                      className={`font-extrabold text-lg ${
                        isEmpty ? 'text-red-950' : 'text-amber-950'
                      }`}
                    >
                      {isEmpty
                        ? `「${med.name}」已經食完喇！`
                        : `「${med.name}」快將食完！`}
                    </p>
                    <p
                      className={`text-sm font-semibold mt-0.5 ${
                        isEmpty ? 'text-red-900' : 'text-amber-900'
                      }`}
                    >
                      {isEmpty
                        ? `存量已用盡（每日需食 ${stock.dailyUsage} 粒）。`
                        : `剩餘約 ${stock.remaining} 粒（每日 ${stock.dailyUsage} 粒），預計 ${formatDateHK(stock.estimatedRunOutDate)} 食完。`}
                    </p>
                    <p className="text-sm text-slate-800 mt-1.5 font-medium">
                      請問呢隻藥覆診時有冇再攞到？定係醫生／醫院無再配、已經唔使再食？
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      setRefillTarget({
                        med,
                        remaining: stock.remaining,
                        addedQty: String(med.totalQuantity || 30),
                      })
                    }
                    className="flex h-13 items-center justify-center gap-2 rounded-2xl bg-teal-700 px-4 font-bold text-white shadow-xs active:bg-teal-800"
                  >
                    <PackagePlus className="w-5 h-5" />
                    覆診已攞新藥（補充數量）
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (
                        window.confirm(
                          `確定將「${med.name}」標記為醫生已停藥？（之後唔會再提醒食呢隻藥，過往食藥紀錄仍會保留）`
                        )
                      ) {
                        onSaveMedication({
                          ...med,
                          active: false,
                          discontinuedAt: new Date().toISOString(),
                        });
                      }
                    }}
                    className="flex h-13 items-center justify-center gap-2 rounded-2xl border-2 border-slate-400 bg-white px-4 font-bold text-slate-800 active:bg-slate-100"
                  >
                    <StopCircle className="w-5 h-5 text-red-600" />
                    醫生無再配（已停藥）
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Due / Overdue Reminder Alert */}
      {dueGroupsToday.length > 0 && (
        <div className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-4 shadow-sm">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-white">
              <BellRing className="w-6 h-6" />
            </div>
            <div className="flex-1">
              <p className="font-bold text-amber-950 text-lg">夠鐘食藥喇！</p>
              <p className="text-sm text-amber-900 mt-0.5">
                以下時間仲未打卡：
                <span className="font-bold">
                  {dueGroupsToday.map((g) => g.timeStr).join('、')}
                </span>
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Daily Med Progress Summary */}
      <div className="rounded-3xl bg-gradient-to-br from-teal-700 to-teal-800 p-5 text-white shadow-md">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-teal-100 text-sm font-medium">
              {isToday ? '今日食藥進度' : `${formatDateHK(selectedDate)} 食藥進度`}
            </p>
            <p className="text-3xl font-extrabold mt-1">
              {totalTaken}{' '}
              <span className="text-xl font-semibold text-teal-200">/ {totalScheduled} 次</span>
            </p>
          </div>
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-white/15 text-xl font-extrabold">
            {progressPct}%
          </div>
        </div>
        <div className="mt-4 h-3.5 w-full overflow-hidden rounded-full bg-teal-950/40">
          <div
            className="h-full rounded-full bg-emerald-300 transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
        {totalScheduled > 0 && totalTaken === totalScheduled && (
          <p className="mt-3 flex items-center gap-1.5 text-sm font-bold text-emerald-200">
            <CheckCircle2 className="w-5 h-5" />
            好叻！今日所有常規藥物已經食齊！
          </p>
        )}
      </div>

      {/* Quick Add Medication Button */}
      <button
        type="button"
        onClick={() => {
          setEditingMed(null);
          setShowMedForm(true);
        }}
        className="flex h-15 w-full items-center justify-center gap-2.5 rounded-2xl border-2 border-teal-700 bg-teal-50 px-4 text-lg font-extrabold text-teal-900 shadow-xs hover:bg-teal-100 active:scale-[0.98] transition"
      >
        <Plus className="w-6 h-6 stroke-[2.5]" />
        新增藥物（影相、首次時間、每日次數）
      </button>

      {/* Empty Medications State */}
      {activeMeds.length === 0 ? (
        <div className="rounded-3xl border-2 border-dashed border-slate-300 bg-white p-8 text-center">
          <Pill className="mx-auto h-12 w-12 text-teal-600" />
          <h3 className="mt-3 text-xl font-bold text-slate-800">尚未加入任何藥物</h3>
          <p className="mt-1.5 text-slate-600 leading-relaxed">
            點擊下方按鈕加入藥物，揀選每日食幾多次同首次服用時間，系統就會自動幫你計好每次食藥提醒時間！
          </p>
          <button
            type="button"
            onClick={() => {
              setEditingMed(null);
              setShowMedForm(true);
            }}
            className="mt-5 inline-flex h-14 items-center gap-2 rounded-2xl bg-teal-700 px-6 font-bold text-white shadow-md hover:bg-teal-800 active:scale-95"
          >
            <Camera className="w-5 h-5" />
            立即加入第一隻藥物
          </button>
        </div>
      ) : (
        <>
          {/* View Mode Switcher: 按時間排序 vs 按藥物摺疊 */}
          <div className="space-y-2">
            <div
              className="grid grid-cols-2 gap-2 rounded-2xl bg-slate-200/80 p-1.5"
              role="tablist"
              aria-label="食藥紀錄顯示模式"
            >
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'byTime'}
                onClick={() => setViewMode('byTime')}
                className={`flex h-12 items-center justify-center gap-2 rounded-xl text-base font-extrabold transition ${
                  viewMode === 'byTime'
                    ? 'bg-white text-teal-800 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Clock className="w-5 h-5" />
                按時間排序
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'byMed'}
                onClick={() => setViewMode('byMed')}
                className={`flex h-12 items-center justify-center gap-2 rounded-xl text-base font-extrabold transition ${
                  viewMode === 'byMed'
                    ? 'bg-white text-teal-800 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Layers className="w-5 h-5" />
                按藥物摺疊
              </button>
            </div>

            {viewMode === 'byMed' && activeMeds.length > 1 && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleToggleExpandAll}
                  className="text-sm font-bold text-teal-700 underline underline-offset-2 px-2 py-1"
                >
                  {allExpanded ? '全部摺疊' : '全部展開'}
                </button>
              </div>
            )}
          </div>

          {/* MODE A: Chronological Time-Based Grouping */}
          {viewMode === 'byTime' && (
            <div className="space-y-4">
              {timeGroups.map(({ timeStr, isNextDay, periodMeta, items, untakenItems, allTaken }) => (
                <section
                  key={`${isNextDay ? 'next' : 'cur'}_${timeStr}`}
                  className={`rounded-3xl border-2 bg-white shadow-sm overflow-hidden ${
                    allTaken ? 'border-emerald-300' : 'border-slate-200'
                  }`}
                >
                  {/* Time Header */}
                  <div
                    className={`flex items-center justify-between px-4 py-3.5 border-b ${
                      allTaken ? 'bg-emerald-50 border-emerald-200' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span
                        className={`flex h-11 w-11 items-center justify-center rounded-xl ${periodMeta.badgeBg} ${periodMeta.badgeText}`}
                      >
                        <Clock className="w-6 h-6" />
                      </span>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-2xl font-extrabold text-slate-900 tracking-tight">
                            {isNextDay ? `翌日 ${timeStr}` : timeStr}
                          </h3>
                          <span
                            className={`rounded-lg px-2 py-0.5 text-xs font-bold ${periodMeta.badgeBg} ${periodMeta.badgeText}`}
                          >
                            {periodMeta.label}
                          </span>
                        </div>
                        <p className="text-xs font-semibold text-slate-500">
                          共 {items.length} 隻藥物需服用
                        </p>
                      </div>
                    </div>

                    <span
                      className={`rounded-full px-3 py-1 text-sm font-bold shrink-0 ${
                        allTaken
                          ? 'bg-emerald-600 text-white'
                          : 'bg-amber-100 text-amber-900 border border-amber-300'
                      }`}
                    >
                      {allTaken ? '已食齊' : `未食 ${untakenItems.length} 隻`}
                    </span>
                  </div>

                  {/* One-tap Check-in Big Button for this Time Group */}
                  {!allTaken && !isFuture && (
                    <div className="px-4 pt-4">
                      <button
                        type="button"
                        onClick={() =>
                          onCheckInTimeGroup(
                            untakenItems.map((item) => ({
                              medicationId: item.med.id,
                              doseIndex: item.slot.doseIndex,
                              scheduledTime: item.slot.effectiveTime,
                            })),
                            selectedDate
                          )
                        }
                        className="flex h-15 w-full items-center justify-center gap-2.5 rounded-2xl bg-teal-700 text-lg font-extrabold text-white shadow-md hover:bg-teal-800 active:scale-[0.98] transition"
                      >
                        <Check className="w-7 h-7 stroke-[3]" />
                        {isToday
                          ? `一鍵打卡：我已食 ${timeStr} 嘅藥`
                          : `補登打卡：${timeStr} 全組已食`}
                      </button>
                    </div>
                  )}

                  {/* Individual Medication Rows */}
                  <div className="divide-y divide-slate-100 p-4 space-y-3">
                    {items.map(({ med, slot }) => {
                      const isTaken = Boolean(slot.log);
                      return (
                        <div
                          key={`${med.id}__${slot.doseIndex}`}
                          className="flex items-center gap-3.5 pt-3 first:pt-0 rounded-2xl transition"
                        >
                          {/* Pill Photo Thumbnail (or Label Photo fallback) */}
                          {med.photoDataUrl || med.labelPhotoDataUrl ? (
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewPhoto({
                                  pillSrc: med.photoDataUrl,
                                  labelSrc: med.labelPhotoDataUrl,
                                  activeView: med.photoDataUrl ? 'pill' : 'label',
                                  title: med.name,
                                  dosage: med.dosage,
                                })
                              }
                              className="relative h-16 w-16 shrink-0 overflow-hidden rounded-2xl border-2 border-slate-200 bg-slate-100 shadow-xs active:scale-95"
                              aria-label={`放大查看 ${med.name} 相片`}
                            >
                              <img
                                src={med.photoDataUrl || med.labelPhotoDataUrl}
                                alt={med.name}
                                className="h-full w-full object-cover"
                              />
                              {med.labelPhotoDataUrl && med.photoDataUrl && (
                                <span className="absolute bottom-0 right-0 rounded-tl-lg bg-indigo-700/90 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                  2相
                                </span>
                              )}
                            </button>
                          ) : (
                            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border-2 border-slate-200 bg-slate-100 text-teal-700">
                              <Pill className="w-8 h-8" />
                            </div>
                          )}

                          {/* Med Info */}
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p
                                className={`font-bold text-base leading-snug ${
                                  isTaken ? 'text-slate-500' : 'text-slate-900'
                                }`}
                              >
                                {med.name}
                              </p>
                              <span className="rounded-md bg-teal-50 border border-teal-200 px-1.5 py-0.5 text-xs font-bold text-teal-800">
                                第 {slot.doseIndex + 1} / {med.doseTimes.length} 次
                              </span>
                            </div>
                            {med.officialName && med.officialName !== med.name && (
                              <p className="text-xs font-medium text-slate-500 mt-0.5 truncate">
                                正宗藥名：{med.officialName}
                              </p>
                            )}
                            <p className="text-sm font-semibold text-teal-800 mt-0.5">
                              劑量：{med.dosage}
                              {stockMap.get(med.id) && (
                                <span className="ml-2 text-xs font-bold text-slate-600">
                                  · 剩餘 {stockMap.get(med.id)!.remaining} 粒
                                </span>
                              )}
                            </p>
                            {slot.isRescheduled && (
                              <p className="mt-1 inline-flex items-center gap-1 rounded-lg bg-amber-100 border border-amber-300 px-2 py-0.5 text-xs font-bold text-amber-950">
                                已自動順延（原 {slot.originalTime} →{' '}
                                {slot.isNextDay ? `翌日 ${slot.effectiveTime}` : slot.effectiveTime}）
                              </p>
                            )}
                            {med.notes && (
                              <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">{med.notes}</p>
                            )}
                            <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
                              {isTaken && slot.log ? (
                                <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-900">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  已食 · {formatTimeHHMM(slot.log.takenAt)}
                                </span>
                              ) : (
                                <span className="inline-flex items-center rounded-lg bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-600">
                                  未食
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  openTimeEditor(med, slot.doseIndex, slot.effectiveTime, slot.log)
                                }
                                className="text-xs font-bold text-teal-700 underline underline-offset-2 py-0.5"
                              >
                                {isTaken ? '改打卡時間' : '補登時間'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingMed(med);
                                  setShowMedForm(true);
                                }}
                                className="inline-flex items-center gap-1 text-xs font-bold text-slate-600 underline underline-offset-2 py-0.5"
                              >
                                <Pencil className="w-3 h-3" />
                                {med.photoDataUrl ? '改藥物/相片' : '影相/改時間'}
                              </button>
                            </div>
                          </div>

                          {/* Individual Check Toggle Button */}
                          <button
                            type="button"
                            onClick={() =>
                              onToggleMedLog(
                                med.id,
                                slot.doseIndex,
                                slot.effectiveTime,
                                selectedDate
                              )
                            }
                            className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border-2 font-bold transition active:scale-95 ${
                              isTaken
                                ? 'border-emerald-600 bg-emerald-600 text-white shadow-sm'
                                : 'border-slate-300 bg-white text-slate-400 hover:border-teal-600'
                            }`}
                            aria-label={isTaken ? `取消 ${med.name} 已食狀態` : `標記 ${med.name} 已食`}
                          >
                            <Check className="w-7 h-7 stroke-[3]" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}

          {/* MODE B: Grouped By Medication (Collapsible / Expandable Cards) */}
          {viewMode === 'byMed' && (
            <div className="space-y-3.5">
              {medSchedules.map(
                ({ med, doses, takenCount, totalCount, allTaken, nextUntaken, hasRescheduled }) => {
                  const isExpanded = Boolean(expandedMedIds[med.id]);

                  return (
                    <section
                      key={med.id}
                      className={`rounded-3xl border-2 bg-white shadow-sm overflow-hidden ${
                        allTaken ? 'border-emerald-300' : 'border-slate-200'
                      }`}
                    >
                      {/* Collapsible Header */}
                      <div
                        className={`flex items-center gap-3.5 p-4 cursor-pointer select-none ${
                          allTaken ? 'bg-emerald-50/70' : 'bg-white'
                        }`}
                        onClick={() => toggleMedExpanded(med.id)}
                        role="button"
                        tabIndex={0}
                        aria-expanded={isExpanded}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            toggleMedExpanded(med.id);
                          }
                        }}
                      >
                        {/* Pill Photo (or Label Photo fallback) */}
                        {med.photoDataUrl || med.labelPhotoDataUrl ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setPreviewPhoto({
                                pillSrc: med.photoDataUrl,
                                labelSrc: med.labelPhotoDataUrl,
                                activeView: med.photoDataUrl ? 'pill' : 'label',
                                title: med.name,
                                dosage: med.dosage,
                              });
                            }}
                            className="relative h-16 w-16 shrink-0 overflow-hidden rounded-2xl border-2 border-slate-200 bg-slate-100"
                            aria-label={`放大查看 ${med.name} 相片`}
                          >
                            <img
                              src={med.photoDataUrl || med.labelPhotoDataUrl}
                              alt={med.name}
                              className="h-full w-full object-cover"
                            />
                            {med.labelPhotoDataUrl && med.photoDataUrl && (
                              <span className="absolute bottom-0 right-0 rounded-tl-lg bg-indigo-700/90 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                2相
                              </span>
                            )}
                          </button>
                        ) : (
                          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border-2 border-slate-200 bg-slate-100 text-teal-700">
                            <Pill className="w-8 h-8" />
                          </div>
                        )}

                        {/* Med Summary Info */}
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-lg font-extrabold text-slate-900 leading-snug">
                              {med.name}
                            </h3>
                          </div>
                          {med.officialName && med.officialName !== med.name && (
                            <p className="text-xs font-medium text-slate-500 mt-0.5 truncate">
                              正宗藥名：{med.officialName}
                            </p>
                          )}
                          <p className="text-sm font-semibold text-teal-800 mt-0.5">
                            劑量：{med.dosage} · 每日 {totalCount} 次
                            {stockMap.get(med.id) && (
                              <span className="ml-1.5 text-xs font-bold text-slate-600">
                                · 剩餘 {stockMap.get(med.id)!.remaining} 粒
                              </span>
                            )}
                          </p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-2">
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                                allTaken
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-amber-100 text-amber-950 border border-amber-300'
                              }`}
                            >
                              {allTaken
                                ? `今日已食齊 (${takenCount}/${totalCount})`
                                : `已食 ${takenCount} / ${totalCount} 次`}
                            </span>
                            {nextUntaken && (
                              <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-700">
                                <Clock className="w-3.5 h-3.5 text-teal-700" />
                                下次：
                                {nextUntaken.isNextDay
                                  ? `翌日 ${nextUntaken.effectiveTime}`
                                  : nextUntaken.effectiveTime}
                              </span>
                            )}
                            {hasRescheduled && (
                              <span className="rounded-lg bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900">
                                已自動順延
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Expand / Collapse Chevron */}
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
                          {isExpanded ? (
                            <ChevronUp className="w-6 h-6" />
                          ) : (
                            <ChevronDown className="w-6 h-6" />
                          )}
                        </div>
                      </div>

                      {/* Expanded Dose List for This Medication */}
                      {isExpanded && (
                        <div className="border-t border-slate-200 bg-slate-50/70 p-4 space-y-3">
                          {med.notes && (
                            <p className="rounded-xl bg-white border border-slate-200 px-3 py-2 text-xs text-slate-600">
                              備註：{med.notes}
                            </p>
                          )}

                          <div className="space-y-2.5">
                            {doses.map((slot) => {
                              const isTaken = Boolean(slot.log);
                              return (
                                <div
                                  key={slot.doseIndex}
                                  className={`flex items-center justify-between gap-3 rounded-2xl border-2 bg-white p-3.5 ${
                                    isTaken ? 'border-emerald-300' : 'border-slate-200'
                                  }`}
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="rounded-lg bg-teal-50 border border-teal-200 px-2 py-0.5 text-xs font-bold text-teal-900">
                                        第 {slot.doseIndex + 1} 次
                                      </span>
                                      <span className="text-xl font-extrabold text-slate-900">
                                        {slot.isNextDay
                                          ? `翌日 ${slot.effectiveTime}`
                                          : slot.effectiveTime}
                                      </span>
                                    </div>

                                    {slot.isRescheduled && (
                                      <p className="mt-1 text-xs font-bold text-amber-800">
                                        因前次延遲，已順延（原 {slot.originalTime}）
                                      </p>
                                    )}

                                    <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
                                      {isTaken && slot.log ? (
                                        <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-900">
                                          <CheckCircle2 className="w-3.5 h-3.5" />
                                          已食 · {formatTimeHHMM(slot.log.takenAt)}
                                        </span>
                                      ) : (
                                        <span className="inline-flex items-center rounded-lg bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-600">
                                          未食
                                        </span>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() =>
                                          openTimeEditor(
                                            med,
                                            slot.doseIndex,
                                            slot.effectiveTime,
                                            slot.log
                                          )
                                        }
                                        className="text-xs font-bold text-teal-700 underline underline-offset-2 py-0.5"
                                      >
                                        {isTaken ? '改打卡時間' : '補登時間'}
                                      </button>
                                    </div>
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() =>
                                      onToggleMedLog(
                                        med.id,
                                        slot.doseIndex,
                                        slot.effectiveTime,
                                        selectedDate
                                      )
                                    }
                                    className={`flex h-13 px-4 shrink-0 items-center justify-center gap-1.5 rounded-2xl border-2 font-extrabold transition active:scale-95 ${
                                      isTaken
                                        ? 'border-emerald-600 bg-emerald-600 text-white'
                                        : 'border-teal-700 bg-teal-700 text-white'
                                    }`}
                                  >
                                    <Check className="w-5 h-5 stroke-[3]" />
                                    {isTaken ? '已食' : '打卡'}
                                  </button>
                                </div>
                              );
                            })}
                          </div>

                          <div className="flex justify-end pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMed(med);
                                setShowMedForm(true);
                              }}
                              className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-slate-300 px-3.5 py-2 text-sm font-bold text-slate-700 active:bg-slate-100"
                            >
                              <Pencil className="w-4 h-4" />
                              修改藥物資料 / 影相
                            </button>
                          </div>
                        </div>
                      )}
                    </section>
                  );
                }
              )}
            </div>
          )}
        </>
      )}

      {/* Photo Lightbox Modal (Supports switching between Pill Photo & Label Photo) */}
      {previewPhoto && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-5"
          onClick={() => setPreviewPhoto(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="w-full max-w-md rounded-3xl bg-white p-4 shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-slate-900">{previewPhoto.title}</h3>
                <p className="text-sm font-semibold text-teal-700">劑量：{previewPhoto.dosage}</p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewPhoto(null)}
                className="flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-slate-800"
                aria-label="關閉預覽"
              >
                <X className="w-6 h-6" />
              </button>
            </div>

            {previewPhoto.pillSrc && previewPhoto.labelSrc && (
              <div className="grid grid-cols-2 gap-2 rounded-2xl bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setPreviewPhoto({ ...previewPhoto, activeView: 'pill' })}
                  className={`h-11 rounded-xl text-sm font-bold ${
                    previewPhoto.activeView === 'pill'
                      ? 'bg-white text-teal-800 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  💊 藥丸相片
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewPhoto({ ...previewPhoto, activeView: 'label' })}
                  className={`h-11 rounded-xl text-sm font-bold ${
                    previewPhoto.activeView === 'label'
                      ? 'bg-white text-indigo-800 shadow-xs'
                      : 'text-slate-600'
                  }`}
                >
                  🏷️ 藥袋標籤
                </button>
              </div>
            )}

            <img
              src={
                previewPhoto.activeView === 'label'
                  ? previewPhoto.labelSrc || previewPhoto.pillSrc
                  : previewPhoto.pillSrc || previewPhoto.labelSrc
              }
              alt={previewPhoto.title}
              className="w-full max-h-[60vh] rounded-2xl object-contain bg-slate-50"
            />
          </div>
        </div>
      )}

      {/* Edit / Backfill Time Modal */}
      {editingTimeTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl space-y-4">
            <h3 className="text-xl font-bold text-slate-900">
              {editingTimeTarget.existingLog ? '修改服藥時間' : '手動補登服藥時間'}
            </h3>
            <p className="text-base text-slate-700">
              藥物：<span className="font-bold">{editingTimeTarget.med.name}</span>（第{' '}
              {editingTimeTarget.doseIndex + 1} 次）
              <br />
              日期：<span className="font-bold">{formatDateHK(selectedDate)}</span>
            </p>
            <p className="text-xs text-teal-800 bg-teal-50 rounded-xl px-3 py-2 font-semibold">
              提示：若實際食藥時間較原定延遲，系統會自動按相隔小時數順延之後嘅提醒時間。
            </p>
            <div>
              <label className="block text-sm font-bold text-slate-700 mb-1.5">
                實際食藥時間
              </label>
              <input
                type="time"
                value={editingTimeTarget.timeValue}
                onChange={(e) =>
                  setEditingTimeTarget({ ...editingTimeTarget, timeValue: e.target.value })
                }
                className="h-14 w-full rounded-2xl border-2 border-slate-300 px-4 text-xl font-bold text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setEditingTimeTarget(null)}
                className="h-13 flex-1 rounded-2xl border-2 border-slate-300 font-bold text-slate-700"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleSaveCustomTime}
                className="h-13 flex-[1.5] rounded-2xl bg-teal-700 font-bold text-white"
              >
                確認儲存
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Refill Stock Modal */}
      {refillTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-3xl bg-white p-5 shadow-2xl space-y-4">
            <h3 className="text-xl font-bold text-slate-900">覆診補充新藥數量</h3>
            <p className="text-base text-slate-700">
              藥物：<span className="font-bold">{refillTarget.med.name}</span>
              <br />
              現時剩餘：<span className="font-bold">{refillTarget.remaining} 粒</span>
            </p>
            <div>
              <label className="block text-sm font-bold text-slate-700 mb-2">
                今次新攞到幾多粒？
              </label>
              <div className="flex flex-wrap gap-2 mb-2.5">
                {[14, 28, 30, 60, 90].map((qty) => (
                  <button
                    key={qty}
                    type="button"
                    onClick={() =>
                      setRefillTarget({ ...refillTarget, addedQty: String(qty) })
                    }
                    className={`h-11 rounded-xl border-2 px-3 text-sm font-bold ${
                      refillTarget.addedQty === String(qty)
                        ? 'border-teal-700 bg-teal-700 text-white'
                        : 'border-slate-300 bg-white text-slate-700'
                    }`}
                  >
                    +{qty} 粒
                  </button>
                ))}
              </div>
              <input
                type="number"
                inputMode="decimal"
                min="1"
                value={refillTarget.addedQty}
                onChange={(e) =>
                  setRefillTarget({ ...refillTarget, addedQty: e.target.value })
                }
                className="h-14 w-full rounded-2xl border-2 border-slate-300 px-4 text-xl font-bold text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>
            <div className="flex gap-3 pt-1">
              <button
                type="button"
                onClick={() => setRefillTarget(null)}
                className="h-13 flex-1 rounded-2xl border-2 border-slate-300 font-bold text-slate-700"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  const addNum = Number(refillTarget.addedQty);
                  if (!addNum || addNum <= 0) return;
                  const newTotal = Number((refillTarget.remaining + addNum).toFixed(1));
                  onSaveMedication({
                    ...refillTarget.med,
                    totalQuantity: newTotal,
                    stockUpdatedAt: new Date().toISOString(),
                    active: true,
                  });
                  setRefillTarget(null);
                }}
                className="h-13 flex-[1.5] rounded-2xl bg-teal-700 font-bold text-white"
              >
                確認補充
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add/Edit Medication Modal directly from Today tab */}
      {showMedForm && (
        <MedicationFormModal
          initialMed={editingMed}
          onSave={(med) => {
            onSaveMedication(med);
            setShowMedForm(false);
            setEditingMed(null);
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
