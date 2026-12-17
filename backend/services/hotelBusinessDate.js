const { DEFAULT_HOTEL_SETTINGS } = require("./hotelSettingsDefaults");

const defaultTimeZone = DEFAULT_HOTEL_SETTINGS.regional.timezone.value;
const daySeconds = 86400;

async function readHotelTimeZone(db, hotelId) {
  const [[row]] = await db.query(
    `SELECT setting_value FROM hotel_settings
     WHERE hotel_id = ? AND setting_section = 'regional' AND setting_key = 'timezone'
     LIMIT 1`,
    [hotelId]
  );

  if (!row) return defaultTimeZone;
  try {
    const timeZone = JSON.parse(row.setting_value);
    if (typeof timeZone !== "string" || !timeZone) return defaultTimeZone;
    new Intl.DateTimeFormat("en", { timeZone });
    return timeZone;
  } catch {
    return defaultTimeZone;
  }
}

function hotelDateFormatter(timeZone) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    calendar: "gregory",
    numberingSystem: "latn",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
}

function formatHotelDate(formatter, instant) {
  const parts = Object.fromEntries(
    formatter.formatToParts(instant).map(({ type, value }) => [type, value])
  );
  return `${parts.year.padStart(4, "0")}-${parts.month}-${parts.day}`;
}

function hotelDate(timeZone, instant = new Date()) {
  return formatHotelDate(hotelDateFormatter(timeZone), instant);
}

function shiftCivilDate(date, days) {
  const value = new Date(date + "T00:00:00Z");
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function createHotelDayBounds(timeZone) {
  const formatter = hotelDateFormatter(timeZone);
  const startByDate = new Map();

  function startOfDay(date) {
    if (startByDate.has(date)) return startByDate.get(date);
    // Find the first UTC second of the hotel date. Each boundary is found
    // independently because midnight and the UTC offset can shift.
    const utcMidnight = Date.parse(date + "T00:00:00Z") / 1000;
    let low = utcMidnight - 1.5 * daySeconds;
    let high = utcMidnight + 1.5 * daySeconds;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (formatHotelDate(formatter, middle * 1000) < date) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    startByDate.set(date, low);
    return low;
  }

  return (from, to = from) => [startOfDay(from), startOfDay(shiftCivilDate(to, 1))];
}

module.exports = { createHotelDayBounds, hotelDate, readHotelTimeZone, shiftCivilDate };
