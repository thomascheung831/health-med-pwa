import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { MedLog, Medication } from '../types/health';
import {
  getEffectiveDoseSchedule,
  toLocalDateKey,
} from '../utils/healthHelpers';

interface MonthCalendarProps {
  selectedDate: string;
  earliestDate: string;
  maxFutureDate: string;
  medications: Medication[];
  medLogs: MedLog[];
  onSelectDate: (dateKey: string) => void;
  onClose: () => void;
}

const WEEKDAY_HEADERS = ['日', '一', '二', '三', '四', '五', '六'];

export function MonthCalendar({
  selectedDate,
  earliestDate,
  maxFutureDate,
  medications,
  medLogs,
  onSelectDate,
  onClose,
}: MonthCalendarProps) {
  const todayKey = toLocalDateKey();
  const [initY, initM] = selectedDate.split('-').map(Number);
  const [viewYear, setViewYear] = useState(initY || new Date().getFullYear());
  const [viewMonth, setViewMonth] = useState((initM || new Date().getMonth() + 1) - 1); // 0-indexed

  const activeMeds = useMemo(() => medications.filter((m) => m.active), [medications]);

  // Index logs by dateKey for fast lookup
  const logsByDate = useMemo(() => {
    const map = new Map<string, MedLog[]>();
    for (const log of medLogs) {
      const list = map.get(log.date) ?? [];
      list.push(log);
      map.set(log.date, list);
    }
    return map;
  }, [medLogs]);

  // Build calendar grid cells for viewYear / viewMonth
  const cells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1);
    const startWeekday = firstDay.getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

    const list: Array<{
      dateKey: string;
      dayNum: number;
      disabled: boolean;
      status: 'none' | 'all' | 'partial' | 'missed' | 'future';
    } | null> = [];

    for (let i = 0; i < startWeekday; i++) {
      list.push(null);
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const dKey = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const disabled = dKey < earliestDate || dKey > maxFutureDate;

      let status: 'none' | 'all' | 'partial' | 'missed' | 'future' = 'none';
      if (!disabled) {
        if (dKey > todayKey) {
          status = 'future';
        } else {
          const dayLogs = logsByDate.get(dKey) ?? [];
          let totalExpected = 0;
          let totalTaken = 0;
          for (const med of activeMeds) {
            const sched = getEffectiveDoseSchedule(med, dayLogs, dKey);
            totalExpected += sched.length;
            totalTaken += sched.filter((s) => Boolean(s.log)).length;
          }
          // Also count logs from discontinued meds if any
          if (totalExpected === 0 && dayLogs.length > 0) {
            status = 'all';
          } else if (totalExpected > 0) {
            if (totalTaken >= totalExpected) {
              status = 'all';
            } else if (totalTaken > 0) {
              status = 'partial';
            } else {
              status = 'missed';
            }
          }
        }
      }

      list.push({ dateKey: dKey, dayNum: day, disabled, status });
    }

    return list;
  }, [viewYear, viewMonth, earliestDate, maxFutureDate, todayKey, logsByDate, activeMeds]);

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  return (
    <div className="rounded-3xl border-2 border-teal-300 bg-white p-4 shadow-md space-y-3">
      {/* Month Header */}
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={handlePrevMonth}
          className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-800 active:bg-slate-200"
          aria-label="上個月"
        >
          <ChevronLeft className="w-6 h-6" />
        </button>

        <div className="flex items-center gap-2">
          <h3 className="text-lg font-extrabold text-slate-900">
            {viewYear} 年 {viewMonth + 1} 月
          </h3>
          <button
            type="button"
            onClick={() => {
              onSelectDate(todayKey);
              onClose();
            }}
            className="rounded-full bg-teal-100 px-2.5 py-0.5 text-xs font-bold text-teal-800"
          >
            今日
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleNextMonth}
            className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-800 active:bg-slate-200"
            aria-label="下個月"
          >
            <ChevronRight className="w-6 h-6" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-600 active:bg-slate-200"
            aria-label="收起月曆"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Weekday Labels */}
      <div className="grid grid-cols-7 gap-1 text-center">
        {WEEKDAY_HEADERS.map((w, idx) => (
          <div
            key={w}
            className={`py-1 text-sm font-bold ${
              idx === 0 || idx === 6 ? 'text-rose-600' : 'text-slate-500'
            }`}
          >
            {w}
          </div>
        ))}
      </div>

      {/* Days Grid */}
      <div className="grid grid-cols-7 gap-1">
        {cells.map((cell, idx) => {
          if (!cell) {
            return <div key={`empty_${idx}`} className="h-12" />;
          }
          const isSelected = cell.dateKey === selectedDate;
          const isToday = cell.dateKey === todayKey;

          return (
            <button
              key={cell.dateKey}
              type="button"
              disabled={cell.disabled}
              onClick={() => {
                onSelectDate(cell.dateKey);
                onClose();
              }}
              className={`relative flex h-12 flex-col items-center justify-center rounded-xl font-bold transition ${
                cell.disabled
                  ? 'text-slate-300 cursor-not-allowed'
                  : isSelected
                    ? 'bg-teal-700 text-white shadow-xs'
                    : isToday
                      ? 'bg-teal-50 text-teal-900 ring-2 ring-teal-500'
                      : 'text-slate-800 hover:bg-slate-100 active:bg-slate-200'
              }`}
            >
              <span className="text-base leading-none">{cell.dayNum}</span>
              {/* Adherence Status Dot */}
              <span className="mt-1 h-2 w-2 rounded-full">
                {cell.status === 'all' && (
                  <span
                    className={`block h-2 w-2 rounded-full ${
                      isSelected ? 'bg-emerald-300' : 'bg-emerald-500'
                    }`}
                  />
                )}
                {cell.status === 'partial' && (
                  <span
                    className={`block h-2 w-2 rounded-full ${
                      isSelected ? 'bg-amber-300' : 'bg-amber-500'
                    }`}
                  />
                )}
                {cell.status === 'missed' && (
                  <span
                    className={`block h-2 w-2 rounded-full border ${
                      isSelected ? 'border-white/70' : 'border-slate-400'
                    }`}
                  />
                )}
              </span>
            </button>
          );
        })}
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center justify-center gap-4 border-t border-slate-100 pt-2.5 text-xs font-bold text-slate-600">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 inline-block" />
          已食齊
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-amber-500 inline-block" />
          部分已食
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full border border-slate-400 inline-block" />
          未打卡
        </span>
      </div>
    </div>
  );
}
