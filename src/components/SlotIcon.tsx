import { Sunrise, Sun, Utensils, Sunset, Moon } from 'lucide-react';
import { TimeSlotId, TIME_SLOT_MAP } from '../types/health';

interface SlotIconProps {
  slot: TimeSlotId;
  className?: string;
}

export function SlotIcon({ slot, className = 'w-6 h-6' }: SlotIconProps) {
  const icon = TIME_SLOT_MAP[slot]?.icon;
  switch (icon) {
    case 'sunrise':
      return <Sunrise className={className} />;
    case 'sun':
      return <Sun className={className} />;
    case 'utensils':
      return <Utensils className={className} />;
    case 'sunset':
      return <Sunset className={className} />;
    case 'moon':
      return <Moon className={className} />;
    default:
      return <Sun className={className} />;
  }
}
