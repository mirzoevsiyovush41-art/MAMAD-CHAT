import { Users } from 'lucide-react';
import { getInitials } from '../lib/format';

interface AvatarProps {
  name: string;
  color?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  online?: boolean;
  isGroup?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'w-7 h-7 text-[11px]',
  sm: 'w-9 h-9 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-14 h-14 text-lg',
  xl: 'w-24 h-24 text-3xl',
};

const DOT_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'w-2 h-2 border',
  sm: 'w-2.5 h-2.5 border-[1.5px]',
  md: 'w-3 h-3 border-2',
  lg: 'w-3.5 h-3.5 border-2',
  xl: 'w-4 h-4 border-2',
};

export function Avatar({
  name,
  color = '#0F766E',
  size = 'md',
  online,
  isGroup,
  className = '',
}: AvatarProps) {
  return (
    <div className={`relative inline-flex shrink-0 select-none ${className}`}>
      <div
        style={{ backgroundColor: isGroup ? '#0F766E' : color }}
        className={`${SIZE_CLASSES[size]} rounded-full flex items-center justify-center font-semibold text-white tracking-tight`}
        aria-hidden="true"
      >
        {isGroup ? (
          <Users className={size === 'sm' ? 'w-4 h-4' : size === 'lg' ? 'w-6 h-6' : 'w-5 h-5'} />
        ) : (
          getInitials(name)
        )}
      </div>
      {online && !isGroup && (
        <span
          className={`absolute bottom-0 right-0 ${DOT_CLASSES[size]} rounded-full bg-emerald-500 border-white dark:border-[#111820]`}
          title="В сети"
        />
      )}
    </div>
  );
}
