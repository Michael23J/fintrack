// Date helpers working on 'YYYY-MM-DD' strings.
//
// "Today" and "this month" are taken in the app's time zone (APP_TIME_ZONE, default
// Asia/Tashkent), not in UTC. Before this, the server's default month was the UTC month, so
// between 00:00 and 05:00 Tashkent time on the 1st an API request without ?month= still got
// the previous month, and the "at most one year ahead" check used the UTC date.
// Remaining limitation: there is one time zone for all users, not one per user.
const env = require('../config/env');

// Intl gives the calendar date in any IANA time zone; 'en-CA' formats it as YYYY-MM-DD.
function today(timeZone = env.appTimeZone, now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(now);
  const get = (type) => parts.find((p) => p.type === type).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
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

function currentMonthStart(timeZone = env.appTimeZone, now = new Date()) {
  return `${today(timeZone, now).slice(0, 7)}-01`;
}

// True only for real calendar dates: rejects 2026-02-30, 2026-13-01, etc.
function isRealDate(isoDate) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === isoDate;
}

module.exports = { today, addDays, shiftMonth, currentMonthStart, isRealDate };
