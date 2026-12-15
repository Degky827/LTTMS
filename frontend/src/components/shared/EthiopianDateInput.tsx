import React, { useMemo } from 'react';
import {
  ETHIOPIAN_MONTHS,
  ethiopianToGregorian,
  formatGregorianIso,
  getMaxDaysInEthiopianMonth
} from '@/lib/offline/ethiopianCalendar';
import { useLanguage } from '@/contexts/LanguageContext';

export interface EthiopianDateValue {
  etYear: number;
  etMonth: number;
  etDay: number;
  etFormatted: string;
  gregorianIso: string;
}

interface EthiopianDateInputProps {
  idPrefix: string;
  label?: string;
  year: number;
  month: number;
  day: number;
  onChange: (value: EthiopianDateValue | null, raw: { year: number; month: number; day: number }) => void;
}

export default function EthiopianDateInput({
  idPrefix,
  label,
  year,
  month,
  day,
  onChange
}: EthiopianDateInputProps) {
  const { language, t } = useLanguage();
  const maxDay = useMemo(() => getMaxDaysInEthiopianMonth(year, month), [year, month]);

  const conversion = useMemo(() => {
    try {
      const g = ethiopianToGregorian(year, month, day);
      return { valid: true as const, iso: formatGregorianIso(g) };
    } catch {
      return { valid: false as const, iso: '' };
    }
  }, [year, month, day]);

  const emitChange = (nextY: number, nextM: number, nextD: number) => {
    try {
      const g = ethiopianToGregorian(nextY, nextM, nextD);
      const etFormatted = `${String(nextY).padStart(4, '0')}-${String(nextM).padStart(2, '0')}-${String(nextD).padStart(2, '0')}`;
      onChange(
        { etYear: nextY, etMonth: nextM, etDay: nextD, etFormatted, gregorianIso: formatGregorianIso(g) },
        { year: nextY, month: nextM, day: nextD }
      );
    } catch {
      onChange(null, { year: nextY, month: nextM, day: nextD });
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium text-slate-800 dark:text-slate-100">
          {label || t('kyc.ethiopianDateLabel')}
        </span>
        {conversion.valid ? (
          <span className="text-xs font-medium px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">
            {t('kyc.gregorianEquivalentLabel')}: {conversion.iso}
          </span>
        ) : (
          <span className="text-xs font-medium px-2 py-0.5 rounded bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-200">
            {t('kyc.invalidEthiopianDate')}
          </span>
        )}
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div>
          <label htmlFor={`${idPrefix}-year`} className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
            {t('kyc.ethiopianYearLabel')}
          </label>
          <input
            id={`${idPrefix}-year`}
            type="number"
            min={1900}
            max={2200}
            value={year}
            onChange={(e) => emitChange(Number(e.target.value), month, day)}
            className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
          />
        </div>

        <div>
          <label htmlFor={`${idPrefix}-month`} className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
            {t('kyc.ethiopianMonthLabel')}
          </label>
          <select
            id={`${idPrefix}-month`}
            value={month}
            onChange={(e) => emitChange(year, Number(e.target.value), day)}
            className="w-full min-h-[44px] px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
          >
            {ETHIOPIAN_MONTHS.map((m) => (
              <option key={m.index} value={m.index}>
                {m.index}. {language === 'am' ? m.am : m.en}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor={`${idPrefix}-day`} className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
            {t('kyc.ethiopianDayLabel')}
          </label>
          <input
            id={`${idPrefix}-day`}
            type="number"
            min={1}
            max={maxDay || 30}
            value={day}
            onChange={(e) => emitChange(year, month, Number(e.target.value))}
            className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
          />
        </div>
      </div>

      {month === 13 && (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {t('kyc.pagumeLeapHint')}
        </p>
      )}
    </div>
  );
}
