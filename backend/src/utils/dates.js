// Date helpers working on 'YYYY-MM-DD' strings in UTC.
// Known limitation: "today" and "this month" use UTC, so for a user in Tashkent (UTC+5)
// the month changes at 05:00 local time, not midnight. Documented in known limitations.

function todayUtc() {
  return new Date().toISOString().slice(0, 10);
}

function addDays(isoDate, days) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// 'YYYY-MM-DD' of the first day of the month `offset` months from the given month start.
function shiftMonth(monthStart, offset) {
  const d = new Date(`${monthStart}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + offset, 1);
  return d.toISOString().slice(0, 10);
}

function currentMonthStart() {
  return `${todayUtc().slice(0, 7)}-01`;
}

// True only for real calendar dates: rejects 2026-02-30, 2026-13-01, etc.
function isRealDate(isoDate) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === isoDate;
}

module.exports = { todayUtc, addDays, shiftMonth, currentMonthStart, isRealDate };
