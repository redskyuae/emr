type AppointmentDetailOption = {
  id: number | string;
  code: string;
};

type AppointmentDetails = {
  appointmentModeId: string;
  appointmentTypeId: string;
  appointmentReasonId: string;
};

type AppointmentDetailsOptions = {
  modes: AppointmentDetailOption[];
  types: AppointmentDetailOption[];
  reasons: AppointmentDetailOption[];
};

const defaultAppointmentDetailCodes = {
  mode: 'INP',
  type: 'NEW',
} as const;

function getDefaultOptionId(
  options: AppointmentDetailOption[],
  currentId: string,
  preferredCode: string
) {
  if (options.some((option) => String(option.id) === currentId)) return currentId;

  const preferredOption = options.find(
    (option) => option.code.trim().toUpperCase() === preferredCode
  );

  return String(preferredOption?.id ?? options[0]?.id ?? '');
}

/** The Reason is asked, never assumed: it starts as Select Reason. */
export function getAppointmentDetailsDefaults(
  current: AppointmentDetails,
  options: AppointmentDetailsOptions
): AppointmentDetails {
  return {
    appointmentModeId: getDefaultOptionId(
      options.modes,
      current.appointmentModeId,
      defaultAppointmentDetailCodes.mode
    ),
    appointmentTypeId: getDefaultOptionId(
      options.types,
      current.appointmentTypeId,
      defaultAppointmentDetailCodes.type
    ),
    appointmentReasonId: options.reasons.some(
      (reason) => String(reason.id) === current.appointmentReasonId
    )
      ? current.appointmentReasonId
      : '',
  };
}
