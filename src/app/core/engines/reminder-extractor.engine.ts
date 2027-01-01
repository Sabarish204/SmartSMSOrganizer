import { ReminderType } from '../models/sms.model';

export interface ExtractedReminder {
  title: string;
  description: string;
  reminderType: ReminderType;
  dueAtMs: number;
  amountMinor: number | null;
}

const MONTH_MAP: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

const BILL_CUE = /\b(bill|statement|emi|payment|recharge|premium|electricity|broadband|credit\s+card|due\s+(?:on|by|date))\b/i;
const PAID_CUE = /\b(thank\s+you\s+for\s+(?:your\s+)?payment|payment\s+received|paid\s+successfully|bill\s+paid|has\s+been\s+paid)\b/i;
const TRAVEL_CUE = /\b(pnr|flight|boarding|train|irctc|indigo|air\s+india|vistara|spicejet|akasa|bus\s+ticket|departs?|departure)\b/i;
const APPT_CUE = /\b(appointment|booking\s+confirmed|consultation|scheduled\s+(?:on|for)|check[- ]?up|interview)\b/i;
const PNR_REGEX = /\bpnr\s*[:#-]?\s*([a-z0-9]{6,10})\b/i;
const AMOUNT_REGEX = /(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i;

const DATE_NAMED_REGEX =
  /\b(\d{1,2})(?:st|nd|rd|th)?[\s/-]+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:[\s,/-]+(\d{2,4}))?\b/i;
const DATE_NUMERIC_REGEX = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})\b/;

/**
 * 100% offline rule-based extractor for upcoming bill, travel, and appointment reminders.
 * Never makes network calls and never logs SMS body text.
 */
export function extractReminderFromSms(
  sender: string,
  body: string,
  receivedAtMs: number
): ExtractedReminder | null {
  const clean = body.trim();
  if (clean.length < 12) return null;

  let reminderType: ReminderType | null = null;
  if (BILL_CUE.test(clean) && !PAID_CUE.test(clean) && /\bdue\b|\blast\s+date\b|\bexpires?\b/i.test(clean)) {
    reminderType = 'bill';
  } else if (TRAVEL_CUE.test(clean) && (PNR_REGEX.test(clean) || /\bdeparts?|boarding|journey|travel\b/i.test(clean))) {
    reminderType = 'travel';
  } else if (APPT_CUE.test(clean)) {
    reminderType = 'appointment';
  }

  if (!reminderType) return null;

  const dueAtMs = parseDueDateMs(clean, receivedAtMs);
  if (dueAtMs === null) return null;

  const amountMinor = parseAmountMinor(clean);
  const pnr = PNR_REGEX.exec(clean)?.[1]?.toUpperCase() ?? null;

  let title: string;
  if (reminderType === 'bill') {
    const label = /\bcredit\s+card\b/i.test(clean)
      ? 'Credit card bill due'
      : /\belectricity\b/i.test(clean)
        ? 'Electricity bill due'
        : /\bbroadband|wifi|fiber\b/i.test(clean)
          ? 'Broadband bill due'
          : /\bemi\b/i.test(clean)
            ? 'EMI payment due'
            : /\brecharge\b/i.test(clean)
              ? 'Recharge due'
              : 'Bill payment due';
    title = `${label} (${sender})`;
  } else if (reminderType === 'travel') {
    const mode = /\bflight|indigo|air\s+india|vistara|spicejet|akasa|boarding\b/i.test(clean)
      ? 'Flight'
      : /\btrain|irctc\b/i.test(clean)
        ? 'Train'
        : 'Trip';
    title = pnr ? `${mode} · PNR ${pnr}` : `${mode} reminder (${sender})`;
  } else {
    title = `Appointment (${sender})`;
  }

  return {
    title,
    description: clean.length > 160 ? `${clean.slice(0, 160)}…` : clean,
    reminderType,
    dueAtMs,
    amountMinor,
  };
}

function parseAmountMinor(text: string): number | null {
  const m = AMOUNT_REGEX.exec(text);
  if (!m) return null;
  const val = Number.parseFloat(m[1].replace(/,/g, ''));
  if (!Number.isFinite(val) || val <= 0 || val > 50_000_000) return null;
  return Math.round(val * 100);
}

function parseDueDateMs(text: string, refMs: number): number | null {
  const ref = new Date(refMs);
  const refYear = ref.getFullYear();

  const named = DATE_NAMED_REGEX.exec(text);
  if (named) {
    const day = Number.parseInt(named[1], 10);
    const month = MONTH_MAP[named[2].toLowerCase()];
    if (month === undefined || day < 1 || day > 31) return null;
    let year = refYear;
    if (named[3]) {
      const y = Number.parseInt(named[3], 10);
      year = y < 100 ? 2000 + y : y;
    } else if (month < ref.getMonth() - 1) {
      year = refYear + 1;
    }
    const candidate = new Date(year, month, day, 9, 0, 0, 0);
    if (candidate.getMonth() !== month) return null;
    return candidate.getTime();
  }

  const numeric = DATE_NUMERIC_REGEX.exec(text);
  if (numeric) {
    const day = Number.parseInt(numeric[1], 10);
    const month = Number.parseInt(numeric[2], 10) - 1;
    let year = Number.parseInt(numeric[3], 10);
    if (year < 100) year += 2000;
    if (month < 0 || month > 11 || day < 1 || day > 31 || year < 2020 || year > 2100) return null;
    const candidate = new Date(year, month, day, 9, 0, 0, 0);
    if (candidate.getMonth() !== month) return null;
    return candidate.getTime();
  }

  if (/\btomorrow\b/i.test(text)) {
    const d = new Date(refYear, ref.getMonth(), ref.getDate() + 1, 9, 0, 0, 0);
    return d.getTime();
  }

  return null;
}
