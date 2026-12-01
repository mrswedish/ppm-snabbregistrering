export interface GdprValidationResult {
  valid: boolean;
  reason?: string;
}

/**
 * Checks free-text fields for patterns resembling Swedish personal identity numbers
 * (personnummer / samordningsnummer, 10 or 12 digits with optional hyphen/plus)
 * or full phone/birth date identifiers to protect patient privacy.
 */
export function validateNoPersonalData(text: string, fieldLabel = 'Textfältet'): GdprValidationResult {
  if (!text || !text.trim()) {
    return { valid: true };
  }

  const normalized = text.trim();

  // Match 10- or 12-digit personnummer patterns: YYYYMMDD-XXXX, YYMMDD-XXXX, YYYYMMDDXXXX, YYMMDDXXXX
  const pnrPattern =
    /\b(?:19|20)?\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01]|[6-8]\d|9[01])[-+\s]?\d{4}\b/;
  if (pnrPattern.test(normalized)) {
    return {
      valid: false,
      reason: `${fieldLabel} får inte innehålla personnummer eller samordningsnummer (10–12 siffror). Ta bort identifierande sifferföljder.`,
    };
  }

  // Ignore ISO date + time stamps (e.g. "2026-11-26 08:30") so clinical timestamps are not
  // misread as 10+ digit personal/phone numbers after stripping spaces and hyphens.
  const withoutTimestamps = normalized.replace(
    /\b(?:19|20)\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])\s+(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?\b/g,
    ' ',
  );

  // Match any contiguous 10+ digit sequence as an extra safety guard
  const longDigitPattern = /\d{10,}/;
  if (longDigitPattern.test(withoutTimestamps.replace(/[\s-]/g, ''))) {
    return {
      valid: false,
      reason: `${fieldLabel} innehåller en lång sifferföljd som kan likna ett person- eller telefonnummer. Använd enbart avidentifierad klinisk information.`,
    };
  }

  return { valid: true };
}
