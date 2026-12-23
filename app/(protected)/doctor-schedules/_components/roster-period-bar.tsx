import { PiCaretLeftLight, PiCaretRightLight } from 'react-icons/pi';

import { Button } from '@/components/ui/button';

type RosterPeriodBarProps = {
  title: string;
  onToday: () => void;
  onMove: (direction: -1 | 1) => void;
};

export function RosterPeriodBar({ title, onMove, onToday }: RosterPeriodBarProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
      <h2 className="text-base font-semibold tracking-tight" aria-live="polite">
        {title}
      </h2>
      <div className="flex">
        <Button
          size="icon"
          variant="outline"
          aria-label="Previous"
          className="rounded-r-none"
          onClick={() => onMove(-1)}
        >
          <PiCaretLeftLight />
        </Button>
        <Button variant="outline" className="-mx-px rounded-none" onClick={onToday}>
          Today
        </Button>
        <Button
          size="icon"
          variant="outline"
          aria-label="Next"
          className="rounded-l-none"
          onClick={() => onMove(1)}
        >
          <PiCaretRightLight />
        </Button>
      </div>
    </div>
  );
}
