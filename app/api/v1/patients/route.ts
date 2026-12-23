import { StatusCodes } from 'http-status-codes';
import { type NextRequest, NextResponse } from 'next/server';
import type { ListPatientsResponse, RegisterPatientRequest, SavePatientResponse } from './types';

import { listPatientDocumentsQuery } from '@/app/api/lib/modules/patient-document/queries/list-patient-documents-query';
import { createPatientCommand } from '@/app/api/lib/modules/patient/commands/create-patient-command';
import { getPatientsQuery } from '@/app/api/lib/modules/patient/queries/get-patients-query';
import type {
  PatientGender,
  PatientRegistrationStatus,
} from '@/app/api/lib/modules/patient/schemas/patient-schema';
import { requireTenantSession, type TenantSession } from '@/app/api/lib/utils/auth-helpers';
import { recordAuditEvent } from '@/app/api/lib/audit/audit-recorder';
import { parsePositiveInteger } from '@/app/api/lib/utils/parser';
import { recordLifecycleEvent } from '@/app/api/lib/analytics/lifecycle-event-recorder';
import { patientRegisteredProperties } from '@/app/api/lib/analytics/lifecycle-patient-properties';

function mutationMessage(status: number, errors: string[]) {
  if (status === StatusCodes.CONFLICT && errors.length === 1) {
    return errors[0];
  }

  return status === StatusCodes.CONFLICT ? 'Conflict' : 'Validation failed';
}

function parseGenderFilter(value: string | null): PatientGender | undefined {
  if (value === 'male' || value === 'female' || value === 'other' || value === 'unknown') {
    return value;
  }

  return undefined;
}

function parseActiveFilter(value: string | null): boolean | undefined {
  if (value === 'true') {
    return true;
  }

  if (value === 'false') {
    return false;
  }

  return undefined;
}

function parseRegistrationStatusFilter(
  value: string | null
): PatientRegistrationStatus | undefined {
  if (value === 'provisional' || value === 'registered') {
    return value;
  }

  return undefined;
}

/**
 * Records the documents saved with a new Patient, one Audit Event each. Like every Audit Event, a
 * failure here is logged and never fails the registration that has already happened.
 */
async function recordRegistrationDocuments(
  tenantSession: TenantSession,
  request: NextRequest,
  patientId: number
) {
  try {
    const result = await listPatientDocumentsQuery(patientId, tenantSession.tenantId);

    if (!result.success) {
      console.error('Audit Event was not recorded', 'patient-document.add', result.errors);
      return;
    }

    for (const document of result.data) {
      // The file name is recorded, never its contents or URL.
      await recordAuditEvent(tenantSession, request, 'patient-document.add', {
        patientId,
        entityId: document.id,
        entityLabel: document.fileName,
        metadata: { contentType: document.contentType, fileSize: document.fileSize },
      });
    }
  } catch (error) {
    console.error('Audit Event was not recorded', 'patient-document.add', error);
  }
}

export async function GET(request: NextRequest) {
  try {
    const tenantSession = await requireTenantSession();

    if (tenantSession instanceof Response) {
      return tenantSession;
    }

    const page = parsePositiveInteger(request.nextUrl.searchParams.get('page'), 1);
    const limit = parsePositiveInteger(request.nextUrl.searchParams.get('limit'), 10);
    const query =
      request.nextUrl.searchParams.get('query')?.trim() ||
      request.nextUrl.searchParams.get('search')?.trim() ||
      undefined;
    const gender = parseGenderFilter(request.nextUrl.searchParams.get('gender'));
    const isActive = parseActiveFilter(request.nextUrl.searchParams.get('isActive'));
    const registrationStatus = parseRegistrationStatusFilter(
      request.nextUrl.searchParams.get('registrationStatus')
    );

    const safePage = Math.max(1, Math.floor(page));
    const safeLimit = Math.min(999, Math.max(1, Math.floor(limit)));

    const queryResult = await getPatientsQuery({
      tenantId: tenantSession.tenantId,
      page: safePage,
      limit: safeLimit,
      query,
      gender,
      isActive,
      registrationStatus,
    });

    if (!queryResult.success) {
      return NextResponse.json(
        { message: 'Validation failed', errors: queryResult.errors },
        { status: queryResult.status ?? StatusCodes.BAD_REQUEST }
      );
    }

    if (!('total' in queryResult)) {
      return NextResponse.json(
        { message: 'Internal Server Error' },
        { status: StatusCodes.INTERNAL_SERVER_ERROR }
      );
    }

    const { data, total } = queryResult;
    const totalPages = total > 0 ? Math.ceil(total / safeLimit) : 0;

    return NextResponse.json<ListPatientsResponse>({
      data,
      meta: {
        total,
        totalPages,
        pageSize: safeLimit,
        pageNumber: safePage,
      },
    });
  } catch {
    return NextResponse.json(
      { message: 'Internal Server Error' },
      { status: StatusCodes.INTERNAL_SERVER_ERROR }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    // Any authenticated Tenant member may register a Patient — intentionally not
    // requireTenantAdminSession. No module enforces Permission-level checks at the
    // route layer yet, so this matches every other module's current posture (Asset,
    // Specialty, etc.), not just a Patient-specific choice.
    const tenantSession = await requireTenantSession();

    if (tenantSession instanceof Response) {
      return tenantSession;
    }

    let payload: unknown;

    try {
      payload = await request.json();
    } catch {
      return NextResponse.json(
        { message: 'Request body must be valid JSON' },
        { status: StatusCodes.BAD_REQUEST }
      );
    }

    const result = await createPatientCommand(payload, tenantSession.tenantId);

    if (!result.success) {
      const status = result.status ?? StatusCodes.BAD_REQUEST;

      return NextResponse.json(
        { message: mutationMessage(status, result.errors), errors: result.errors },
        { status }
      );
    }

    await recordAuditEvent(tenantSession, request, 'patient.create', {
      entityId: result.data.id,
      patientId: result.data.id,
      entityLabel: result.data.mrn,
    });

    // The command has validated the payload by now.
    if ((payload as RegisterPatientRequest).documents?.length) {
      await recordRegistrationDocuments(tenantSession, request, result.data.id);
    }

    if (result.data.registrationStatus === 'registered') {
      recordLifecycleEvent(tenantSession, request, 'patient_registered', () =>
        patientRegisteredProperties(result.data, 'direct')
      );
    }

    return NextResponse.json<SavePatientResponse>(
      { data: result.data },
      { status: StatusCodes.CREATED }
    );
  } catch {
    return NextResponse.json(
      { message: 'Internal Server Error' },
      { status: StatusCodes.INTERNAL_SERVER_ERROR }
    );
  }
}
