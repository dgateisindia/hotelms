const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  createHotelDayBounds,
  hotelDate,
  readHotelTimeZone,
  shiftCivilDate,
} = require("../backend/services/hotelBusinessDate");

const epochSecond = (iso) => Date.parse(iso) / 1000;

test("Kolkata business dates roll over at midnight even while UTC is on the previous date", () => {
  const before = new Date("2026-12-04T18:29:59Z");
  const at = new Date("2026-12-04T18:30:00Z");
  assert.equal(hotelDate("Asia/Kolkata", before), "2026-12-04");
  assert.equal(hotelDate("Asia/Kolkata", at), "2026-12-05");
  assert.deepEqual(createHotelDayBounds("Asia/Kolkata")("2026-12-05"), [
    epochSecond("2026-12-04T18:30:00Z"),
    epochSecond("2026-12-05T18:30:00Z"),
  ]);
});

test("Inclusive report dates span 23-hour and 25-hour hotel days", () => {
  const boundsFor = createHotelDayBounds("America/Los_Angeles");
  const spring = boundsFor("2026-03-08");
  const autumn = boundsFor("2026-11-01");
  assert.deepEqual(spring, [epochSecond("2026-03-08T08:00Z"), epochSecond("2026-03-09T07:00Z")]);
  assert.deepEqual(autumn, [epochSecond("2026-11-01T07:00Z"), epochSecond("2026-11-02T08:00Z")]);
  assert.deepEqual(boundsFor("2026-03-07", "2026-03-09"), [
    epochSecond("2026-03-07T08:00Z"),
    epochSecond("2026-03-10T07:00Z"),
  ]);
  assert.equal(shiftCivilDate("2026-01-01", -1), "2025-12-31");
});

test("Timezone lookup uses the assigned hotel and handles missing or invalid saved values", async () => {
  const rowsByHotel = {
    5: [{ setting_value: '"America/Los_Angeles"' }],
    6: [{ setting_value: '"Invalid/Zone"' }],
  };
  const db = {
    async query(sql, [hotelId]) {
      assert.match(sql, /WHERE hotel_id = \? AND setting_section = 'regional' AND setting_key = 'timezone'/);
      return [rowsByHotel[hotelId] || []];
    },
  };

  assert.equal(await readHotelTimeZone(db, 5), "America/Los_Angeles");
  assert.equal(await readHotelTimeZone(db, 6), "Asia/Kolkata");
  assert.equal(await readHotelTimeZone(db, 7), "Asia/Kolkata");
});
