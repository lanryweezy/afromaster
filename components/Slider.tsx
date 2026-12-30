import React from 'react';

interface SliderProps {
  label: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  name: string;
  id?: string;
  unit?: string;
  formatValue?: (value: number) => string;
}

const Slider: React.FC<SliderProps> = ({
  label,
  min,
  max,
  step = 1,
  value,
  onChange,
  name,
  id,
  unit = '',
  formatValue,
}) => {
  const inputId = id || name;
  const formatted = formatValue
    ? formatValue(value)
    : `${step < 1 ? value.toFixed(1) : Math.round(value)}${unit}`;

  return (
    <div className="w-full">
      <div className="flex justify-between items-center mb-1.5">
        {label ? (
          <label htmlFor={inputId} className="text-xs font-medium text-stone-700">
            {label}
          </label>
        ) : (
          <span />
        )}
        <span className="text-xs font-mono tabular-nums text-[#141413] bg-surface px-2 py-0.5 rounded border border-hairline">
          {formatted}
        </span>
      </div>
      <input
        type="range"
        id={inputId}
        name={name}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={onChange}
        className="w-full studio-slider"
      />
    </div>
  );
};

export default Slider;