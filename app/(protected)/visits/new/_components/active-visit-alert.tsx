import Link from 'next/link';
import { CiCircleAlert } from 'react-icons/ci';

import type { Visit } from '@/app/api/lib/modules/visit/schemas/visit-schema';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';

import { visitStatusPresentation } from '../../_utils/visit-status';

/** Tells staff, as soon as the Patient is chosen, that another Visit cannot be created for them. */
export function ActiveVisitAlert({ visit }: { visit: Visit }) {
  return (
    <Alert variant="destructive">
      <CiCircleAlert className="size-4" />
      <AlertTitle>
        {visit.patient.firstName} {visit.patient.lastName} already has an Active Visit
      </AlertTitle>
      <AlertDescription className="space-y-3">
        <p>
          {[
            visit.visitNumber,
            visitStatusPresentation(visit.status).label,
            visit.visitDate,
            visit.doctor?.name,
          ]
            .filter(Boolean)
            .join(' · ')}
          . Complete or cancel it before creating another Visit.
        </p>
        <Button asChild size="sm" variant="outline" className="no-underline!">
          <Link href={`/visits/${visit.id}`}>Open {visit.visitNumber}</Link>
        </Button>
      </AlertDescription>
    </Alert>
  );
}
