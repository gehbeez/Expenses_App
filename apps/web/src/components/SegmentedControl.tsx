'use client';

import { useRef, type KeyboardEvent } from 'react';
import { useLanguage } from '../language/LanguageProvider.tsx';

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
  lang?: string;
}

/**
 * SegmentedControl contract (EP-070): a radio group of two to five short choices. The
 * selected option shows a check mark and weight as well as colour (EP-069, D2). Every option
 * stays in the tab order, as before; arrow keys also move and select, mirrored in Arabic.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  label,
  labelledBy,
  wrap = false,
}: {
  options: readonly SegmentOption<T>[];
  value: T | null;
  onChange: (value: T) => void;
  label?: string;
  labelledBy?: string;
  wrap?: boolean;
}) {
  const { language } = useLanguage();
  const group = useRef<HTMLDivElement>(null);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const forward = language === 'ar' ? 'ArrowLeft' : 'ArrowRight';
    const backward = language === 'ar' ? 'ArrowRight' : 'ArrowLeft';
    const step =
      event.key === forward || event.key === 'ArrowDown'
        ? 1
        : event.key === backward || event.key === 'ArrowUp'
          ? -1
          : 0;
    if (step === 0) return;
    const enabled = options.filter((o) => !o.disabled);
    if (enabled.length === 0) return;
    event.preventDefault();
    const at = enabled.findIndex((o) => o.value === value);
    const next = enabled[(at + step + enabled.length) % enabled.length]!;
    onChange(next.value);
    group.current
      ?.querySelector<HTMLButtonElement>(`[data-value="${CSS.escape(next.value)}"]`)
      ?.focus();
  }

  return (
    <div
      ref={group}
      className={wrap ? 'segmented segmented-wrap' : 'segmented'}
      role="radiogroup"
      aria-label={label}
      aria-labelledby={labelledBy}
      onKeyDown={onKeyDown}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          lang={option.lang}
          className="segment"
          data-value={option.value}
          aria-checked={value === option.value}
          disabled={option.disabled}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
