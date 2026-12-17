import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import type { BookingTreatment } from './book-appointment-demo-data';
import {
  getDefaultTreatmentSelection,
  getTreatmentSelectionState,
} from './book-appointment-demo-data';
import { CatalogueSelection, PlanSelection } from './treatment-session-section';

vi.mock('@/app/queries/identity-access/useCurrentUser', () => ({
  useTenantTimeZone: () => 'Asia/Dubai',
}));

function plan(
  id: number,
  sessions: Array<{
    id: string;
    sessionNumber: number;
    isBookable: boolean;
    unavailableReason?: 'Completed' | 'Reserved by another Appointment';
  }>
): BookingTreatment {
  return {
    id,
    treatmentId: id + 100,
    patientTreatmentPlanId: id,
    name: `Plan ${id}`,
    code: `PLAN-${id}`,
    sessionStructure: 'SEQUENCED',
    defaultTotalSessions: null,
    status: 'In Progress',
    plannedSessions: sessions.length,
    completedSessions: sessions.filter((session) => session.unavailableReason === 'Completed')
      .length,
    selectionMode: 'EXISTING_PLAN',
    sessions: sessions.map((session) => ({
      ...session,
      label: `Session ${session.sessionNumber}`,
      procedure: 'Procedure',
      duration: 30,
      setupMinutes: 5,
      cleaningMinutes: 5,
      preparation: '',
      warning: '',
      equipment: '',
      roomType: 'Therapy room',
      therapistSkill: 'Therapist',
      status: session.isBookable ? 'Pending' : 'Unavailable',
      unavailableReason: session.unavailableReason ?? null,
      completedAt: null,
      reservedAppointment: null,
    })),
  };
}

describe('Treatment and Session selection state', () => {
  it('should display the selected catalogue Treatment label instead of serialized object data', () => {
    const treatment = plan(10, []);
    treatment.name = 'Abhyanga';
    treatment.code = 'ABH';
    treatment.selectionMode = 'CATALOGUE';
    treatment.patientTreatmentPlanId = null;

    const markup = renderToStaticMarkup(
      createElement(CatalogueSelection, {
        control: null as never,
        isProvisional: false,
        treatments: [treatment],
        selectedTreatment: treatment,
        selectedSession: null,
        search: '',
        isLoading: false,
        error: null,
        onTreatmentChange: () => {},
        onSearchChange: () => {},
        onRetry: () => {},
      })
    );

    expect(markup).toContain('value="Abhyanga · ABH"');
    expect(markup).not.toContain('&quot;name&quot;');
  });

  it('should auto-select the only current Plan and its lowest bookable Session', () => {
    const plans = [
      plan(10, [
        { id: '102', sessionNumber: 2, isBookable: true },
        { id: '101', sessionNumber: 1, isBookable: true },
      ]),
    ];

    expect(getDefaultTreatmentSelection(plans, '')).toEqual({
      patientTreatmentPlanId: '10',
      patientTreatmentPlanSessionId: '101',
    });
  });

  it('should render Sessions as cards without rendering Treatment cards', () => {
    const plans = [
      plan(10, [
        { id: '101', sessionNumber: 1, isBookable: true },
        {
          id: '102',
          sessionNumber: 2,
          isBookable: false,
          unavailableReason: 'Completed',
        },
      ]),
    ];

    const markup = renderToStaticMarkup(
      createElement(PlanSelection, {
        control: null as never,
        plans,
        treatments: [],
        canAssignTreatment: true,
        selectedTreatment: plans[0],
        selectedSession: plans[0].sessions[0],
        search: '',
        isLoading: false,
        error: null,
        onPlanChange: () => {},
        onTreatmentChange: () => {},
        onSearchChange: () => {},
        onSessionChange: () => {},
        onRetry: () => {},
        onAddSessions: () => {},
      })
    );

    expect(markup).toContain('id="patient-treatment-selection"');
    expect(markup).toContain('Search current Plans or Treatment masters');
    expect(markup).toContain('aria-label="Select Session"');
    expect(markup).toContain('aria-label="Select Session 1 of 2"');
    expect(markup).toContain('View details for Session 2 of 2, Completed');
    expect(markup).not.toContain('1 of 2 Sessions completed');
  });

  it('should render appended Sessions with their current Plan numbering instead of a copied stale label', () => {
    const sessions = Array.from({ length: 8 }, (_, index) => ({
      id: String(101 + index),
      sessionNumber: index + 1,
      isBookable: true,
    }));
    const selectedPlan = plan(10, sessions);
    selectedPlan.sessions[6].label = 'Session 6 of 6 · Abhyanga';
    selectedPlan.sessions[7].label = 'Session 6 of 6 · Abhyanga';

    const markup = renderToStaticMarkup(
      createElement(PlanSelection, {
        control: null as never,
        plans: [selectedPlan],
        treatments: [],
        canAssignTreatment: true,
        selectedTreatment: selectedPlan,
        selectedSession: selectedPlan.sessions[0],
        search: '',
        isLoading: false,
        error: null,
        onPlanChange: () => {},
        onTreatmentChange: () => {},
        onSearchChange: () => {},
        onSessionChange: () => {},
        onRetry: () => {},
        onAddSessions: () => {},
      })
    );

    expect(markup).toContain('Session 7 of 8 · Abhyanga');
    expect(markup).toContain('Session 8 of 8 · Abhyanga');
    expect(markup).not.toContain('Session 6 of 6 · Abhyanga');
  });

  it('should render an Add Sessions card for a Repeatable current Plan with assignment access', () => {
    const repeatablePlan = plan(10, [{ id: '101', sessionNumber: 1, isBookable: true }]);
    repeatablePlan.sessionStructure = 'REPEATABLE';

    const markup = renderToStaticMarkup(
      createElement(PlanSelection, {
        control: null as never,
        plans: [repeatablePlan],
        treatments: [],
        canAssignTreatment: true,
        selectedTreatment: repeatablePlan,
        selectedSession: repeatablePlan.sessions[0],
        search: '',
        isLoading: false,
        error: null,
        onPlanChange: () => {},
        onTreatmentChange: () => {},
        onSearchChange: () => {},
        onSessionChange: () => {},
        onRetry: () => {},
        onAddSessions: () => {},
      })
    );

    expect(markup).toContain('Add Sessions');
    expect(markup).toContain('Extend this Treatment Plan');
  });

  it('should render an Add Sessions card for a Sequenced current Plan with assignment access', () => {
    const sequencedPlan = plan(10, [{ id: '101', sessionNumber: 1, isBookable: true }]);

    const markup = renderToStaticMarkup(
      createElement(PlanSelection, {
        control: null as never,
        plans: [sequencedPlan],
        treatments: [],
        canAssignTreatment: true,
        selectedTreatment: sequencedPlan,
        selectedSession: sequencedPlan.sessions[0],
        search: '',
        isLoading: false,
        error: null,
        onPlanChange: () => {},
        onTreatmentChange: () => {},
        onSearchChange: () => {},
        onSessionChange: () => {},
        onRetry: () => {},
        onAddSessions: () => {},
      })
    );

    expect(markup).toContain('Add Sessions');
    expect(markup).toContain('Extend this Treatment Plan');
  });

  it('should preserve a manual bookable Session choice on a refreshed result', () => {
    const plans = [
      plan(10, [
        { id: '101', sessionNumber: 1, isBookable: true },
        { id: '102', sessionNumber: 2, isBookable: true },
      ]),
    ];

    expect(getDefaultTreatmentSelection(plans, '10', '102')).toEqual({
      patientTreatmentPlanId: '10',
      patientTreatmentPlanSessionId: '102',
    });
  });

  it('should require an explicit Plan choice when multiple current Plans exist', () => {
    const plans = [
      plan(10, [{ id: '101', sessionNumber: 1, isBookable: true }]),
      plan(20, [{ id: '201', sessionNumber: 1, isBookable: true }]),
    ];

    expect(getDefaultTreatmentSelection(plans, '')).toEqual({
      patientTreatmentPlanId: '',
      patientTreatmentPlanSessionId: '',
    });
    expect(getDefaultTreatmentSelection(plans, '20')).toEqual({
      patientTreatmentPlanId: '20',
      patientTreatmentPlanSessionId: '201',
    });
  });

  it('should keep unavailable Sessions visible and exclude them from default selection', () => {
    const plans = [
      plan(10, [
        {
          id: '101',
          sessionNumber: 1,
          isBookable: false,
          unavailableReason: 'Completed',
        },
        {
          id: '102',
          sessionNumber: 2,
          isBookable: false,
          unavailableReason: 'Reserved by another Appointment',
        },
        { id: '103', sessionNumber: 3, isBookable: true },
      ]),
    ];

    expect(plans[0].sessions).toHaveLength(3);
    expect(getDefaultTreatmentSelection(plans, '')).toEqual({
      patientTreatmentPlanId: '10',
      patientTreatmentPlanSessionId: '103',
    });
  });

  it('should prefer a conflict over catalogue fallback when current Plans have no bookable Session', () => {
    const plans = [
      plan(10, [
        {
          id: '101',
          sessionNumber: 1,
          isBookable: false,
          unavailableReason: 'Reserved by another Appointment',
        },
      ]),
    ];

    expect(getTreatmentSelectionState({ isLoading: false, plans, canAssign: true })).toBe(
      'CONFLICT'
    );
  });

  it('should expose catalogue only for zero current Plans with assignment permission', () => {
    expect(getTreatmentSelectionState({ isLoading: false, plans: [], canAssign: true })).toBe(
      'CATALOGUE'
    );
    expect(getTreatmentSelectionState({ isLoading: false, plans: [], canAssign: false })).toBe(
      'CATALOGUE_FORBIDDEN'
    );
  });

  it('should expose loading before any selection state', () => {
    expect(
      getTreatmentSelectionState({
        isLoading: true,
        plans: [plan(10, [{ id: '101', sessionNumber: 1, isBookable: true }])],
        canAssign: true,
      })
    ).toBe('LOADING');
  });
});
