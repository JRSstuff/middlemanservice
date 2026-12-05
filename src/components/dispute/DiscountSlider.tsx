import React, { useId } from 'react';

interface DiscountSliderProps {
  label: string;
  value: number;
  onChange: (pct: number) => void;
  min: number;
  max: number;
}

/** Percent slider limited to the allowed discount range. */
export const DiscountSlider: React.FC<DiscountSliderProps> = ({ label, value, onChange, min, max }) => {
  const id = useId();
  const fixed = min === max;

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between">
        <label htmlFor={id} className="text-sm font-medium text-ink">
          {label}
        </label>
        <output htmlFor={id} className="font-mono text-lg font-bold text-ink">
          {value}%
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={1}
        value={value}
        disabled={fixed}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-valuetext={`${value} percent`}
        className="h-11 w-full cursor-pointer accent-green disabled:cursor-not-allowed disabled:opacity-60"
      />
      <div className="flex justify-between text-[11px] text-ink-light">
        <span>{min}%</span>
        <span>{max}%</span>
      </div>
    </div>
  );
};

export default DiscountSlider;
