((root, factory) => {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PulseMedicationCalendar = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, () => {
  const PREFIX = 'pulsevida_medicamentos_v1_';
  const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

  function isoDate(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function parseDate(value) {
    if (!value) return null;
    const match = DATE_PATTERN.exec(String(value).trim());
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date(year, month - 1, day);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
    return date;
  }

  function normalizeTime(value) {
    const raw = String(value || '').trim();
    if (TIME_PATTERN.test(raw)) return raw;
    const shortMatch = /^([0-9]):([0-5]\d)$/.exec(raw);
    if (shortMatch) return `0${shortMatch[1]}:${shortMatch[2]}`;
    return null;
  }

  function storageKey(userId) {
    return `${PREFIX}${encodeURIComponent(String(userId || ''))}`;
  }

  function validMedication(item) {
    return Boolean(item && typeof item.id === 'string' && item.id.length <= 100
      && typeof item.name === 'string' && item.name.trim()
      && typeof item.dose === 'string' && item.dose.trim()
      && Array.isArray(item.times) && item.times.length > 0
      && item.times.every(time => TIME_PATTERN.test(time))
      && parseDate(item.startDate)
      && (!item.endDate || parseDate(item.endDate)));
  }

  function readSnapshot(storage, userId) {
    const empty = { items: [], log: {} };
    if (!storage || !userId) return empty;
    try {
      const parsed = JSON.parse(storage.getItem(storageKey(userId)) || '{}');
      const items = Array.isArray(parsed.items) ? parsed.items.filter(validMedication) : [];
      const log = parsed.log && typeof parsed.log === 'object' && !Array.isArray(parsed.log) ? parsed.log : {};
      return { items, log };
    } catch {
      return empty;
    }
  }

  function writeSnapshot(storage, userId, snapshot) {
    if (!storage || !userId) return false;
    try {
      storage.setItem(storageKey(userId), JSON.stringify({
        items: Array.isArray(snapshot?.items) ? snapshot.items.filter(validMedication) : [],
        log: snapshot?.log && typeof snapshot.log === 'object' ? snapshot.log : {}
      }));
      return true;
    } catch {
      return false;
    }
  }

  function addMedication(snapshot, draft = {}) {
    const base = {
      items: Array.isArray(snapshot?.items) ? snapshot.items.filter(validMedication) : [],
      log: snapshot?.log && typeof snapshot.log === 'object' ? { ...snapshot.log } : {}
    };
    const name = String(draft.name || '').trim().slice(0, 120);
    const dose = (String(draft.dose || '').trim() || 'Conforme a receita').slice(0, 120);
    const startDate = parseDate(draft.startDate) ? String(draft.startDate).trim() : isoDate();
    const rawEnd = String(draft.endDate || '').trim();
    const endDate = rawEnd && parseDate(rawEnd) ? rawEnd : '';
    const notes = String(draft.notes || '').trim().slice(0, 400);
    const rawTimes = Array.isArray(draft.times) ? draft.times : String(draft.times || '').split(',');
    const times = [...new Set(rawTimes.map(normalizeTime).filter(Boolean))].sort();

    if (!name || !times.length) return base;
    if (endDate && endDate < startDate) return base;

    const id = String(draft.id || `med_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`).slice(0, 100);
    const record = { id, name, dose, times, startDate, endDate, notes };
    if (!validMedication(record)) return base;

    return { ...base, items: [...base.items, record] };
  }

  function isScheduledOn(item, dateValue) {
    return validMedication(item) && Boolean(parseDate(dateValue))
      && item.startDate <= dateValue && (!item.endDate || item.endDate >= dateValue);
  }

  function dosesForDate(items, dateValue, snapshot = { log: {} }) {
    const log = snapshot?.log?.[dateValue] || {};
    return (Array.isArray(items) ? items : [])
      .filter(item => isScheduledOn(item, dateValue))
      .flatMap(medication => medication.times.map(time => ({
        medication,
        time,
        taken: log[`${medication.id}|${time}`] === true
      })))
      .sort((a, b) => a.time.localeCompare(b.time) || a.medication.name.localeCompare(b.medication.name, 'pt-BR'));
  }

  function toggleDose(snapshot, dateValue, medicationId, time) {
    const normalizedTime = normalizeTime(time);
    if (!parseDate(dateValue) || !normalizedTime) return snapshot;
    const next = { items: snapshot?.items || [], log: { ...(snapshot?.log || {}) } };
    const dayLog = { ...(next.log[dateValue] || {}) };
    const key = `${medicationId}|${normalizedTime}`;
    if (dayLog[key] === true) delete dayLog[key];
    else dayLog[key] = true;
    if (Object.keys(dayLog).length) next.log[dateValue] = dayLog;
    else delete next.log[dateValue];
    return next;
  }

  function removeMedication(snapshot, medicationId) {
    const next = { items: (snapshot?.items || []).filter(item => item.id !== medicationId), log: {} };
    for (const [dateValue, dayLog] of Object.entries(snapshot?.log || {})) {
      const filtered = Object.fromEntries(Object.entries(dayLog || {}).filter(([key]) => !key.startsWith(`${medicationId}|`)));
      if (Object.keys(filtered).length) next.log[dateValue] = filtered;
    }
    return next;
  }

  function monthGrid(year, monthIndex) {
    const first = new Date(year, monthIndex, 1);
    const offset = (first.getDay() + 6) % 7;
    const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
    const cells = Array(42).fill(null);
    for (let day = 1; day <= daysInMonth; day += 1) {
      cells[offset + day - 1] = isoDate(new Date(year, monthIndex, day));
    }
    return cells;
  }

  function shiftMonth(dateValue, amount) {
    const date = parseDate(dateValue);
    if (!date || !Number.isInteger(amount)) return isoDate();
    const firstOfTarget = new Date(date.getFullYear(), date.getMonth() + amount, 1);
    const lastDay = new Date(firstOfTarget.getFullYear(), firstOfTarget.getMonth() + 1, 0).getDate();
    return isoDate(new Date(firstOfTarget.getFullYear(), firstOfTarget.getMonth(), Math.min(date.getDate(), lastDay)));
  }

  return {
    addMedication,
    dosesForDate,
    isScheduledOn,
    isoDate,
    monthGrid,
    normalizeTime,
    parseDate,
    readSnapshot,
    removeMedication,
    shiftMonth,
    storageKey,
    toggleDose,
    validMedication,
    writeSnapshot
  };
});