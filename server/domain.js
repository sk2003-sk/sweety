export const slots = ['Morning (fasting)', 'After breakfast', 'After lunch', 'After dinner'];

export class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function today() {
  const now = new Date();
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
}

export function validateDate(value, currentDate) {
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) {
    throw new RequestError(400, 'Please enter a valid date.');
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new RequestError(400, 'Please enter a valid date.');
  }
  if (value > currentDate) throw new RequestError(400, 'Date cannot be in the future.');
  return value;
}

export function validateReading(body, currentDate) {
  const { date, slot, value } = body ?? {};
  if (value == null || (typeof value === 'string' && !value.trim())) {
    throw new RequestError(400, 'Please enter a glucose value.');
  }
  if (!Number.isInteger(value) || value < 40 || value > 600) {
    throw new RequestError(400, 'Value must be a whole number between 40 and 600 mg/dl.');
  }
  if (!Number.isInteger(slot) || slot < 1 || slot > slots.length) {
    throw new RequestError(400, 'Please choose one of the four time slots.');
  }
  return [validateDate(date, currentDate), slot, value];
}

export function reportRanges(date) {
  const first = date.slice(0, 7) + '-01';
  const previousEnd = new Date(new Date(first).getTime() - 86_400_000).toISOString().slice(0, 10);
  return {
    daily: [date, date],
    monthToDate: [first, date],
    monthly: [previousEnd.slice(0, 7) + '-01', previousEnd],
  };
}
