import React from 'react';

interface DropdownProps<T extends string | number>
  extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'value' | 'onChange'> {
  label: string;
  name?: string;
  options: T[];
  value: T;
  onChange: (event: React.ChangeEvent<HTMLSelectElement>) => void;
  optionDisplayNames?: Partial<Record<T, string>>;
  helpText?: string;
}

const Dropdown = <T extends string | number,>({
  label,
  name,
  options,
  value,
  onChange,
  optionDisplayNames,
  className = '',
  helpText,
  id,
  ...props
}: DropdownProps<T>): React.ReactElement => {
  const selectId = id || name || label.toLowerCase().replace(/\s+/g, '-');
  return (
    <div className={`w-full ${className}`}>
      <label htmlFor={selectId} className="block text-xs font-medium text-stone-600 mb-1.5">
        {label}
      </label>
      <div className="relative">
        <select
          id={selectId}
          name={name}
          value={value}
          onChange={onChange}
          className="w-full appearance-none studio-control rounded-lg px-3.5 py-2.5 pr-9 text-sm text-[#141413] focus:outline-none cursor-pointer"
          {...props}
        >
          {options.map((option) => (
            <option key={String(option)} value={option} className="bg-white text-[#141413]">
              {optionDisplayNames?.[option] ?? option}
            </option>
          ))}
        </select>
        <div className="absolute inset-y-0 right-0 flex items-center pr-3 pointer-events-none text-stone-500">
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
          </svg>
        </div>
      </div>
      {helpText && <p className="mt-1.5 text-xs text-stone-500">{helpText}</p>}
    </div>
  );
};

export default Dropdown;