export const PATIENT_ID_PATTERN = /^[A-Z0-9][A-Z0-9-]{0,31}$/;

export const normalizePatientId = (value: string): string =>
  value.trim().toUpperCase();

export const isValidPatientId = (value: string): boolean =>
  PATIENT_ID_PATTERN.test(value);