import React from 'react';

interface AnimatedOpenArchLogoProps {
  variant?: 'groove' | 'bloom';
  size?: 'sm' | 'md' | 'lg';
  label?: string;
}

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg', { box: string; svg: string }> = {
  sm: { box: 'w-10 h-10 rounded-lg', svg: 'w-6 h-6' },
  md: { box: 'w-14 h-14 rounded-xl', svg: 'w-9 h-9' },
  lg: { box: 'w-16 h-16 rounded-2xl', svg: 'w-10 h-10' },
};

const BARS = [
  { x: 5.5, y: 34, w: 5, h: 10, delayGroove: '0.24s', delayBloom: '0.24s' },
  { x: 13.5, y: 24, w: 5, h: 29, delayGroove: '0.16s', delayBloom: '0.16s' },
  { x: 21.5, y: 15, w: 5, h: 18, delayGroove: '0.08s', delayBloom: '0.08s' },
  { x: 29.5, y: 9, w: 5, h: 19, delayGroove: '0s', delayBloom: '0s' },
  { x: 37.5, y: 15, w: 5, h: 18, delayGroove: '0.08s', delayBloom: '0.08s' },
  { x: 45.5, y: 24, w: 5, h: 29, delayGroove: '0.16s', delayBloom: '0.16s' },
  { x: 53.5, y: 34, w: 5, h: 10, delayGroove: '0.24s', delayBloom: '0.24s' },
];

const AnimatedOpenArchLogo: React.FC<AnimatedOpenArchLogoProps> = ({
  variant = 'groove',
  size = 'md',
  label = 'Afromaster mastering animation',
}) => {
  const dims = SIZE_CLASSES[size];
  const modeClass = variant === 'bloom' ? 'open-arch-bloom' : 'open-arch-groove';

  return (
    <div
      className={`${dims.box} bg-[#141413] text-[#f6f4ef] inline-flex items-center justify-center shrink-0 shadow-sm`}
      role="img"
      aria-label={label}
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 64 64"
        fill="currentColor"
        className={`${dims.svg} ${modeClass}`}
        aria-hidden="true"
      >
        {BARS.map((bar, idx) => (
          <rect
            key={idx}
            x={bar.x}
            y={bar.y}
            width={bar.w}
            height={bar.h}
            rx={2.5}
            className="open-arch-bar"
            style={{
              animationDelay: variant === 'bloom' ? bar.delayBloom : bar.delayGroove,
            }}
          />
        ))}
        <rect
          x={21.5}
          y={36}
          width={21}
          height={5}
          rx={2.5}
          className="open-arch-cross"
        />
      </svg>
    </div>
  );
};

export default AnimatedOpenArchLogo;
