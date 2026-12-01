const test = require('node:test');
const assert = require('node:assert/strict');
const calendar = require('../public/js/medication-calendar');

function fakeStorage() {
  const values = new Map();
  return {
    values,
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); }
  };
}

const item = (id, overrides = {}) => ({
  id,
  name: `Remédio ${id}`,
  dose: 'conforme prescrição',
  times: ['08:00', '20:00'],
  startDate: '2026-11-01',
  endDate: '2026-11-30',
  ...overrides
});

test('agenda é salva por conta e não se mistura entre usuários locais', () => {
  const storage = fakeStorage();
  const first = { items: [item('a')], log: {} };
  assert.equal(calendar.writeSnapshot(storage, 11, first), true);
  assert.equal(calendar.readSnapshot(storage, 11).items.length, 1);
  assert.equal(calendar.readSnapshot(storage, 12).items.length, 0);
});

test('armazenamento inválido ou indisponível falha em segurança', () => {
  const storage = { getItem() { return '{'; }, setItem() { throw new Error('quota'); } };
  assert.deepEqual(calendar.readSnapshot(storage, 11), { items: [], log: {} });
  assert.equal(calendar.writeSnapshot(storage, 11, { items: [], log: {} }), false);
  assert.equal(calendar.writeSnapshot(null, 11, { items: [], log: {} }), false);
});

test('dose aparece somente entre as datas inicial e final do plano', () => {
  const med = item('a');
  assert.equal(calendar.isScheduledOn(med, '2026-10-31'), false);
  assert.equal(calendar.isScheduledOn(med, '2026-11-01'), true);
  assert.equal(calendar.isScheduledOn(med, '2026-11-30'), true);
  assert.equal(calendar.isScheduledOn(med, '2026-12-01'), false);
});

test('doses do dia são ordenadas por horário e refletem marcações', () => {
  const meds = [item('a', { name: 'Alfa', times: ['20:00', '08:00'] }), item('b', { name: 'Beta', times: ['08:00'] })];
  const snapshot = { items: meds, log: { '2026-11-10': { 'a|08:00': true } } };
  const doses = calendar.dosesForDate(meds, '2026-11-10', snapshot);
  assert.deepEqual(doses.map(dose => [dose.medication.id, dose.time, dose.taken]), [
    ['a', '08:00', true], ['b', '08:00', false], ['a', '20:00', false]
  ]);
});

test('marcação é específica por data e horário e pode ser desfeita', () => {
  const snapshot = { items: [item('a')], log: {} };
  const marked = calendar.toggleDose(snapshot, '2026-11-10', 'a', '08:00');
  assert.equal(calendar.dosesForDate(marked.items, '2026-11-10', marked)[0].taken, true);
  assert.equal(calendar.dosesForDate(marked.items, '2026-11-11', marked)[0].taken, false);
  const undone = calendar.toggleDose(marked, '2026-11-10', 'a', '08:00');
  assert.equal(calendar.dosesForDate(undone.items, '2026-11-10', undone)[0].taken, false);
});

test('calendário mensal começa na coluna de segunda-feira e sempre tem seis semanas', () => {
  const cells = calendar.monthGrid(2026, 10);
  assert.equal(cells.length, 42);
  assert.equal(cells[0], null);
  assert.equal(cells[6], '2026-11-01');
  assert.equal(cells[35], '2026-11-30');
});

test('navegação mensal preserva o dia quando possível e limita meses curtos', () => {
  assert.equal(calendar.shiftMonth('2026-11-30', 1), '2026-12-30');
  assert.equal(calendar.shiftMonth('2026-01-31', 1), '2026-02-28');
});

test('remover plano também elimina marcações locais associadas', () => {
  const snapshot = { items: [item('a'), item('b')], log: { '2026-11-10': { 'a|08:00': true, 'b|20:00': true } } };
  const result = calendar.removeMedication(snapshot, 'a');
  assert.deepEqual(result.items.map(med => med.id), ['b']);
  assert.deepEqual(result.log['2026-11-10'], { 'b|20:00': true });
});
