import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

/** Tells a Legacy Patient apart from one registered in the EMR. */
export function PatientOriginBadge({ isLegacy }: { isLegacy: boolean }) {
  return (
    <Badge
      variant="outline"
      title={isLegacy ? 'Patient from the previous system' : 'Patient created in this application'}
      className={cn(
        'h-5 px-2',
        isLegacy
          ? 'border-legacy/30 bg-legacy/10 text-legacy'
          : 'border-primary/30 bg-primary/10 text-primary'
      )}
    >
      {isLegacy ? 'Legacy' : 'Created here'}
    </Badge>
  );
}
