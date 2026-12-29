export interface SmsSegmentInfo {
  encoding: 'GSM-7' | 'Unicode';
  length: number;
  segments: number;
  remaining: number;
  limitPerSegment: number;
}

// Standard GSM 03.38 basic character set + common extended characters (which cost 2 septets).
const GSM7_BASIC = new Set(
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞ ÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà"
);
const GSM7_EXTENDED = new Set('^{}\\[~]|€\f');

export function calculateSmsSegments(text: string): SmsSegmentInfo {
  if (!text) {
    return { encoding: 'GSM-7', length: 0, segments: 1, remaining: 160, limitPerSegment: 160 };
  }

  let isUnicode = false;
  let gsmUnits = 0;

  for (const ch of text) {
    if (GSM7_BASIC.has(ch)) {
      gsmUnits += 1;
    } else if (GSM7_EXTENDED.has(ch)) {
      gsmUnits += 2;
    } else {
      isUnicode = true;
      break;
    }
  }

  if (isUnicode) {
    // JS UTF-16 length matches Android SmsManager UCS-2 code-unit counting (emoji = 2 units).
    const length = text.length;
    if (length <= 70) {
      return { encoding: 'Unicode', length, segments: 1, remaining: 70 - length, limitPerSegment: 70 };
    }
    const segments = Math.ceil(length / 67);
    return {
      encoding: 'Unicode',
      length,
      segments,
      remaining: segments * 67 - length,
      limitPerSegment: 67,
    };
  }

  if (gsmUnits <= 160) {
    return { encoding: 'GSM-7', length: gsmUnits, segments: 1, remaining: 160 - gsmUnits, limitPerSegment: 160 };
  }
  const segments = Math.ceil(gsmUnits / 153);
  return {
    encoding: 'GSM-7',
    length: gsmUnits,
    segments,
    remaining: segments * 153 - gsmUnits,
    limitPerSegment: 153,
  };
}
