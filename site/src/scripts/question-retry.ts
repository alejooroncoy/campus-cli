// Retry only when the API explicitly confirms the failed AI request was
// released. A lost connection can have an unknown outcome and is not proof
// that repeating it is free of a second quota charge.
export function questionFailure(message: string, code?: string): Error & { campusRetryable: boolean; campusCode?: string } {
  return Object.assign(new Error(message), { campusRetryable: code === 'AI_FAILED', campusCode: code });
}
// Resultados esperados del flujo (cuota, límite de invitado, bloqueo, redirecciones
// a login o universidad). El alumno ya ve el aviso: no son fallas para Error tracking.
const expectedCodes = new Set(['CAMPUS_QUOTA', 'CAMPUS_BLOCKED', 'LOGIN_REQUIRED_GUEST_LIMIT']);
export function expectedQuestionRedirect(message: string): Error & { campusExpected: true } {
  return Object.assign(new Error(message), { campusExpected: true as const });
}
export function isExpectedQuestionOutcome(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const { campusExpected, campusCode } = error as Error & { campusExpected?: boolean; campusCode?: string };
  return campusExpected === true || (campusCode !== undefined && expectedCodes.has(campusCode));
}
export function questionErrorCode(error: unknown): string | undefined {
  return error instanceof Error ? (error as Error & { campusCode?: string }).campusCode : undefined;
}
export function canRetryQuestion(error: unknown): boolean {
  return error instanceof Error && (error as Error & { campusRetryable?: boolean }).campusRetryable === true;
}
