export interface OtpExtractionResult {
  otpCode: string;
  expiresInMinutes: number | null;
  confidence: number;
  isDeliveryPin: boolean;
}

const STRONG_OTP_KEYWORDS =
  /\b(otp|one[- ]time\s+(?:password|passcode|pin|code)|verification\s+code|security\s+code|auth(?:entication)?\s+code|login\s+code|mpin|cvv\s+otp)\b/i;

const DELIVERY_PIN_KEYWORDS = /\b(delivery\s+pin|delivery\s+code|handover\s+code|share\s+(?:this\s+)?(?:pin|code)\s+with\s+(?:the\s+)?(?:delivery|driver|partner))\b/i;

const CODE_AFTER_KEYWORD =
  /\b(?:otp|one[- ]time\s+(?:password|passcode|code)|verification\s+code|security\s+code|login\s+code|delivery\s+pin|pin|code)\b(?:\s+is|\s*[:=-]|\s+for\b[^.]{0,30}?\bis)?\s*([A-Z]{1,2}-\d{4,6}|\d{4,8})\b/i;

const CODE_BEFORE_KEYWORD =
  /\b([A-Z]{1,2}-\d{4,6}|\d{4,8})\b(?=\s+(?:is\s+your|is\s+the)\s+(?:\w+\s+){0,2}(?:otp|one[- ]time|verification|security|login|secret|auth)\b)/i;

const GENERIC_OTP_LINE =
  /\b(\d{4,8})\b(?=[^.\n]{0,40}\b(?:valid\s+for|expires?\s+in|do\s+not\s+share)\b)/i;

const EXPIRY_MINUTES_REGEX =
  /\b(?:valid\s+for|expires?\s+in)\s+(\d{1,3})\s*(min(?:ute)?s?|sec(?:ond)?s?|hrs?|hours?)\b/i;

/**
 * 100% offline OTP extraction engine with false-positive protection.
 * Never logs OTP values.
 */
export function extractOtp(body: string): OtpExtractionResult | null {
  const text = body.trim();
  if (!text) return null;

  const isDeliveryPin = DELIVERY_PIN_KEYWORDS.test(text);
  const hasStrongKeyword = STRONG_OTP_KEYWORDS.test(text) || isDeliveryPin;

  // Reject pure transaction/promotional alerts lacking OTP phrasing
  if (!hasStrongKeyword && !/\b(?:do\s+not\s+share|expires?\s+in|valid\s+for)\b/i.test(text)) {
    return null;
  }

  let match = CODE_AFTER_KEYWORD.exec(text) ?? CODE_BEFORE_KEYWORD.exec(text);
  let confidence = isDeliveryPin ? 0.88 : 0.96;

  if (!match && hasStrongKeyword) {
    match = GENERIC_OTP_LINE.exec(text);
    confidence = 0.82;
  }

  if (!match) return null;
  const candidate = match[1].trim();

  if (isLikelyFalsePositive(candidate, text)) {
    return null;
  }

  return {
    otpCode: candidate,
    expiresInMinutes: extractExpiryMinutes(text),
    confidence,
    isDeliveryPin,
  };
}

function isLikelyFalsePositive(candidate: string, fullText: string): boolean {
  // Ignore plain 4-digit years when no leading zero and preceded by date context
  if (/^(19|20)\d{2}$/.test(candidate)) {
    const idx = fullText.indexOf(candidate);
    const before = fullText.slice(Math.max(0, idx - 10), idx);
    if (/[/-]$|\b(on|year|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\b/i.test(before)) {
      return true;
    }
  }

  // Ignore if immediately preceded by currency symbol / A/c mask
  const escaped = candidate.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const currencyPrefix = new RegExp(`(?:rs\\.?|inr|usd|\\$|€|£|a/c\\s*(?:xx|\\*+)|xx|\\*{2,})\\s*${escaped}`, 'i');
  if (currencyPrefix.test(fullText)) {
    return true;
  }

  return false;
}

function extractExpiryMinutes(text: string): number | null {
  const m = EXPIRY_MINUTES_REGEX.exec(text);
  if (!m) return null;
  const value = Number(m[1]);
  const unit = m[2].toLowerCase();
  if (!Number.isFinite(value) || value <= 0) return null;
  if (unit.startsWith('sec')) return Math.max(1, Math.round(value / 60));
  if (unit.startsWith('h')) return value * 60;
  return value;
}
