const db = require('../config/db').promisePool;
const { createHotelDayBounds, hotelDate, readHotelTimeZone } = require('../services/hotelBusinessDate');

// ============================================================
// Helpers
// ============================================================
const fmt = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
const monthShort = (d) => d.toLocaleDateString('en-IN', { timeZone: 'UTC', month: 'short' });

const ROOM_TYPE_COLORS = {
  Standard: '#6b7280',
  Deluxe: '#3b82f6',
  Suite: '#f59e0b',
  Executive: '#8b5cf6',
  'Presidential Suite': '#ef4444',
};
const FALLBACK_COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ef4444', '#06b6d4', '#ec4899'];

const STATUS_COLORS = {
  pending:'#f59e0b',
  confirmed:'#3b82f6',
  checked_in:'#10b981',
  checked_out:'#6b7280',
  cancelled:'#ef4444',
  no_show:'#ef4444',
};

const ATT_STATUS_COLORS = { present: '#10b981', absent: '#ef4444', half_day: '#f59e0b', leave: '#8b5cf6' };

// Builds `count` buckets of the given granularity, ending today (inclusive).
// unit: 'day' | 'week' | 'month'
// NOTE: 'week' buckets are rolling 7-day windows anchored on today, not
// calendar (Mon-Sun) weeks — simpler to compute and fine for trend display,
// but flag it if you need ISO week alignment for reporting elsewhere.
function buildBuckets(period, anchorDate) {
  const now = anchorDate;
  let count, unit;
  if (period === 'daily') { count = 14; unit = 'day'; }
  else if (period === 'weekly') { count = 8; unit = 'week'; }
  else { count = 6; unit = 'month'; }

  const buckets = [];
  for (let i = count - 1; i >= 0; i--) {
    let start, end, label;
    if (unit === 'day') {
      const d = new Date(now); d.setUTCDate(now.getUTCDate() - i);
      start = fmt(d); end = fmt(d);
      label = d.toLocaleDateString('en-IN', { timeZone: 'UTC', day: '2-digit', month: 'short' });
    } else if (unit === 'week') {
      const endD = new Date(now); endD.setUTCDate(now.getUTCDate() - i * 7);
      const startD = new Date(endD); startD.setUTCDate(endD.getUTCDate() - 6);
      start = fmt(startD); end = fmt(endD);
      label = `${String(startD.getUTCDate()).padStart(2, '0')} ${monthShort(startD)}`;
    } else {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
      const endD = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i + 1, 0));
      start = fmt(d); end = fmt(endD);
      label = d.toLocaleDateString('en-IN', { timeZone: 'UTC', month: 'short', year: '2-digit' });
    }
    buckets.push({ start, end, label });
  }
  return { buckets, count, unit };
}

// Shifts a start/end pair back by one full window length (for "last period" comparisons)
function shiftBack(start, end, count, unit) {
  if (unit === 'month') {
    const s = new Date(start);
    const prevStart = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() - count, 1));
    const prevEnd = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() - count + 1, 0));
    return { start: fmt(prevStart), end: fmt(prevEnd) };
  }
  const days = unit === 'week' ? 7 : 1;
  const shift = count * days;
  const sd = new Date(start); sd.setUTCDate(sd.getUTCDate() - shift);
  const ed = new Date(end); ed.setUTCDate(ed.getUTCDate() - shift);
  return { start: fmt(sd), end: fmt(ed) };
}

function colorFor(label, idx, map) {
  return map[label] || FALLBACK_COLORS[idx % FALLBACK_COLORS.length];
}

function futureLabels(period, count, lastBucket) {
  const labels = [];
  const unit = period === 'daily' ? 'day' : period === 'weekly' ? 'week' : 'month';
  const base = new Date(lastBucket.end);
  for (let i = 1; i <= count; i++) {
    let d, label;
    if (unit === 'day') {
      d = new Date(base); d.setUTCDate(base.getUTCDate() + i);
      label = d.toLocaleDateString('en-IN', { timeZone: 'UTC', day: '2-digit', month: 'short' });
    } else if (unit === 'week') {
      d = new Date(base); d.setUTCDate(base.getUTCDate() + i * 7);
      label = `${String(d.getUTCDate()).padStart(2, '0')} ${monthShort(d)}`;
    } else {
      d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + i, 1));
      label = d.toLocaleDateString('en-IN', { timeZone: 'UTC', month: 'short', year: '2-digit' });
    }
    labels.push(label);
  }
  return labels;
}

// ============================================================
// GET /api/reports/overview?period=daily|weekly|monthly
// ============================================================

// UI-R6B CUSTOM DATE

function parseCustomReportDate(value) {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    return null;
  }

  const date = new Date(value + 'T00:00:00Z');

  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    return null;
  }

  return date;
}

function shiftCustomReportDate(value, days) {
  const date = parseCustomReportDate(value);

  if (!date) {
    throw new Error('Invalid custom report date');
  }

  date.setUTCDate(date.getUTCDate() + days);

  return date.toISOString().slice(0, 10);
}

function customReportDays(from, to) {
  return Math.round(
    (
      parseCustomReportDate(to) -
      parseCustomReportDate(from)
    ) / 86400000
  ) + 1;
}

function buildCustomReportBuckets(from, to) {
  const totalDays = customReportDays(from, to);

  const bucketSize = Math.ceil(totalDays / 12);

  const buckets = [];

  for (
    let offset = 0;
    offset < totalDays;
    offset += bucketSize
  ) {
    const start = shiftCustomReportDate(from, offset);

    const end = shiftCustomReportDate(
      from,
      Math.min(
        totalDays - 1,
        offset + bucketSize - 1
      )
    );

    buckets.push({
      start,
      end,
      label: start === end
        ? start.slice(5)
        : `${start.slice(5)} - ${end.slice(5)}`
    });
  }

  return {
    buckets,
    count: buckets.length,
    unit: 'day'
  };
}

const getReportsOverview = async (req, res) => {
  const hotelId = req.dbUser.hotelId;

  try {
    const allowedPeriods = [
      'daily',
      'weekly',
      'monthly',
      'custom'
    ];

    const period = allowedPeriods.includes(req.query.period)
      ? req.query.period
      : 'monthly';

    let customRange = null;

    if (period === 'custom') {
      const from = req.query.from;
      const to = req.query.to;

      const fromDate = parseCustomReportDate(from);
      const toDate = parseCustomReportDate(to);

      if (
        !fromDate ||
        !toDate ||
        fromDate > toDate
      ) {
        return res.status(400).json({
          success: false,
          message: 'Invalid custom range. Use YYYY-MM-DD with From <= To.'
        });
      }

      const duration = customReportDays(from, to);

      if (duration < 1 || duration > 366) {
        return res.status(400).json({
          success: false,
          message: 'Custom report range cannot exceed 366 days.'
        });
      }

      customRange = {
        from,
        to,
        duration
      };
    }

    const requestedAnchor = customRange?.to || req.query.date;
    let anchorDate = requestedAnchor ? parseCustomReportDate(requestedAnchor) : null;
    if (requestedAnchor && !anchorDate) {
      return res.status(400).json({ success: false, message: 'Invalid date query param — expected YYYY-MM-DD' });
    }

    const timeZone = await readHotelTimeZone(db, hotelId);
    anchorDate ??= parseCustomReportDate(hotelDate(timeZone));
    const boundsFor = createHotelDayBounds(timeZone);

    const bucketConfiguration = customRange
      ? buildCustomReportBuckets(
          customRange.from,
          customRange.to
        )
      : buildBuckets(period, anchorDate);

    const {
      buckets,
      count,
      unit
    } = bucketConfiguration;

    const rangeStart = buckets[0].start;
    const rangeEnd = buckets[buckets.length - 1].end;

    const prevRange = customRange
      ? {
          start: shiftCustomReportDate(
            rangeStart,
            -customRange.duration
          ),
          end: shiftCustomReportDate(
            rangeStart,
            -1
          )
        }
      : shiftBack(
          rangeStart,
          rangeEnd,
          count,
          unit
        );

    // ---- Total rooms (used for occupancy/RevPAR math) ----
    const [[roomCountRow]] = await db.query(
      `SELECT COUNT(*) AS total FROM rooms WHERE hotel_id=?`,
      [hotelId]
    );
    const totalRooms = Number(roomCountRow.total || 0);

    // ---- Revenue + booking trend, bucket by bucket (also fetches the
    // equivalent bucket from the previous period, for the dashed comparison line) ----
    const revenueTrend = [];
    const bookingTrend = [];
    for (const b of buckets) {
      const [[cur]] = await db.query(
        `SELECT COALESCE(SUM(CASE WHEN transaction_type='payment' THEN amount WHEN transaction_type='refund' THEN -amount ELSE 0 END),0) AS revenue
         FROM payments
         WHERE hotel_id=? AND payment_status='success' AND UNIX_TIMESTAMP(payment_date) >= ? AND UNIX_TIMESTAMP(payment_date) < ?`,
        [hotelId, ...boundsFor(b.start, b.end)]
      );
      const prevBucket = customRange
        ? {
            start: shiftCustomReportDate(
              b.start,
              -customRange.duration
            ),
            end: shiftCustomReportDate(
              b.end,
              -customRange.duration
            )
          }
        : shiftBack(b.start, b.end, count, unit);
      const [[prev]] = await db.query(
        `SELECT COALESCE(SUM(CASE WHEN transaction_type='payment' THEN amount WHEN transaction_type='refund' THEN -amount ELSE 0 END),0) AS revenue
         FROM payments
         WHERE hotel_id=? AND payment_status='success' AND UNIX_TIMESTAMP(payment_date) >= ? AND UNIX_TIMESTAMP(payment_date) < ?`,
        [hotelId, ...boundsFor(prevBucket.start, prevBucket.end)]
      );
      const [[bkg]] = await db.query(
        `SELECT COUNT(*) AS cnt FROM bookings WHERE hotel_id=? AND DATE(check_in) BETWEEN ? AND ?`,
        [hotelId, b.start, b.end]
      );
      revenueTrend.push({ label: b.label, thisPeriod: Number(cur.revenue), lastPeriod: Number(prev.revenue) });
      bookingTrend.push({ label: b.label, count: bkg.cnt });
    }

    // ---- Stat cards: current range vs previous equivalent range ----
    const [[revCur]] = await db.query(
      `SELECT COALESCE(SUM(CASE WHEN transaction_type='payment' THEN amount WHEN transaction_type='refund' THEN -amount ELSE 0 END),0) AS revenue
       FROM payments
       WHERE hotel_id=? AND payment_status='success' AND UNIX_TIMESTAMP(payment_date) >= ? AND UNIX_TIMESTAMP(payment_date) < ?`,
      [hotelId, ...boundsFor(rangeStart, rangeEnd)]
    );
    const [[revPrev]] = await db.query(
      `SELECT COALESCE(SUM(CASE WHEN transaction_type='payment' THEN amount WHEN transaction_type='refund' THEN -amount ELSE 0 END),0) AS revenue
       FROM payments
       WHERE hotel_id=? AND payment_status='success' AND UNIX_TIMESTAMP(payment_date) >= ? AND UNIX_TIMESTAMP(payment_date) < ?`,
      [hotelId, ...boundsFor(prevRange.start, prevRange.end)]
    );
    const [[bkgCur]] = await db.query(
      `SELECT COUNT(*) AS total, SUM(booking_status='cancelled') AS cancelled
       FROM bookings WHERE hotel_id=? AND DATE(check_in) BETWEEN ? AND ?`,
      [hotelId, rangeStart, rangeEnd]
    );
    const [[bkgPrev]] = await db.query(
      `SELECT COUNT(*) AS total, SUM(booking_status='cancelled') AS cancelled
       FROM bookings WHERE hotel_id=? AND DATE(check_in) BETWEEN ? AND ?`,
      [hotelId, prevRange.start, prevRange.end]
    );

      // ============================================================
      // CANONICAL ROOM-NIGHT KPIs
      // ============================================================

      // Backward-compatible unique-room count used by Reports.js.
      // This value is NOT used to calculate occupancy percentage.
      // Distinct currently-associated booked rooms touched by
      // overnight stays in the selected range.
      //
      // This field is informational only. Occupancy percentage is
      // calculated from sold room-nights below.
      const occupiedRoomsInRangeQuery = `
        SELECT
          COUNT(DISTINCT room_id) AS occupiedRooms

        FROM bookings

        WHERE hotel_id = ?

          AND stay_type =
              'overnight'

          AND booking_status IN (
            'confirmed',
            'checked_in',
            'checked_out'
          )

          AND DATE(check_in) <
              DATE_ADD(
                ?,
                INTERVAL 1 DAY
              )

          AND DATE(check_out) >
              ?`;
      const [[occupiedRoomCur]] =
        await db.query(
          occupiedRoomsInRangeQuery,
          [
            hotelId,
            rangeEnd,
            rangeStart,
          ]
        );


      // ------------------------------------------------------------
      // SOLD ROOM-NIGHTS
      //
      // Includes:
      // confirmed
      // checked_in
      // checked_out
      //
      // Excludes:
      // pending
      // cancelled
      // no_show
      // ------------------------------------------------------------

      // ============================================================
      // SOLD OVERNIGHT ROOM-NIGHTS
      //
      // Occupancy denominator/numerator is based on scheduled
      // overnight stay dates.
      //
      // Day-use stays are intentionally excluded from standard
      // overnight Occupancy / ADR / RevPAR.
      // ============================================================

      const soldRoomNightsQuery = `
        SELECT
          COALESCE(
            SUM(
              GREATEST(
                0,

                DATEDIFF(
                  LEAST(
                    DATE(check_out),

                    DATE_ADD(
                      ?,
                      INTERVAL 1 DAY
                    )
                  ),

                  GREATEST(
                    DATE(check_in),
                    ?
                  )
                )
              )
            ),

            0
          ) AS soldRoomNights

        FROM bookings

        WHERE hotel_id = ?

          AND stay_type =
              'overnight'

          AND booking_status IN (
            'confirmed',
            'checked_in',
            'checked_out'
          )

          AND DATE(check_in) <
              DATE_ADD(
                ?,
                INTERVAL 1 DAY
              )

          AND DATE(check_out) >
              ?`;


      // ============================================================
      // STAY-BASED ROOM REVENUE
      // ============================================================
      // ============================================================
      // FINANCIAL REPORTING CONTRACT
      //
      // payments is the canonical cash ledger available here.
      // Successful payments minus successful refunds are therefore
      // reported as NET COLLECTIONS.
      //
      // booking_room_history is physical room-assignment history.
      // Its segment duration must not be multiplied by
      // rate_per_night and presented as billed room revenue.
      // ============================================================
      const [[soldCur]] =
        await db.query(
          soldRoomNightsQuery,
          [
            rangeEnd,
            rangeStart,
            hotelId,
            rangeEnd,
            rangeStart,
          ]
        );


      const [[soldPrev]] =
        await db.query(
          soldRoomNightsQuery,
          [
            prevRange.end,
            prevRange.start,
            hotelId,
            prevRange.end,
            prevRange.start,
          ]
        );


      const daysInRange =
        Math.max(
          1,
          Math.round(
            (
              new Date(rangeEnd) -
              new Date(rangeStart)
            ) /
            86400000
          ) + 1
        );


      const prevDaysInRange =
        Math.max(
          1,
          Math.round(
            (
              new Date(prevRange.end) -
              new Date(prevRange.start)
            ) /
            86400000
          ) + 1
        );


      const availableRoomNights =
        totalRooms *
        daysInRange;


      const previousAvailableRoomNights =
        totalRooms *
        prevDaysInRange;


      const soldRoomNights =
        Number(
          soldCur.soldRoomNights ||
          0
        );


      const previousSoldRoomNights =
        Number(
          soldPrev.soldRoomNights ||
          0
        );


      const netCollections =
        Number(
          revCur.revenue ||
          0
        );


      const netCollectionsPrev =
        Number(
          revPrev.revenue ||
          0
        );

      const occupancyRate =
        availableRoomNights > 0
          ? Math.round(
              (
                soldRoomNights /
                availableRoomNights
              ) *
              1000
            ) / 10
          : 0;


      const occupancyRatePrev =
        previousAvailableRoomNights > 0
          ? Math.round(
              (
                previousSoldRoomNights /
                previousAvailableRoomNights
              ) *
              1000
            ) / 10
          : 0;


      // ============================================================
      // CASH COLLECTION RATIOS
      //
      // These are intentionally NOT ADR or RevPAR.
      //
      // Collections / Sold Room-Night:
      // net cash collected in range / sold overnight room-nights.
      //
      // Collections / Available Room-Night:
      // net cash collected in range / available room-nights.
      // ============================================================

      const collectionsPerSoldRoomNight =
        soldRoomNights > 0

          ? Math.round(
              netCollections /
              soldRoomNights
            )

          : 0;


      const collectionsPerAvailableRoomNight =
        availableRoomNights > 0

          ? Math.round(
              netCollections /
              availableRoomNights
            )

          : 0;

    const pctChange = (curr, prev) => (prev > 0 ? Math.round(((curr - prev) / prev) * 1000) / 10 : (curr > 0 ? 100 : 0));

      const stats = {
        netCollections,

        netCollectionsChangePct:
          pctChange(
            netCollections,
            netCollectionsPrev
          ),

        occupancyRate,

        occupancyRateChangePct:
          pctChange(
            occupancyRate,
            occupancyRatePrev
          ),

        totalBookings:
          bkgCur.total,

        totalBookingsChangePct:
          pctChange(
            bkgCur.total,
            bkgPrev.total
          ),

        cancellationRate:
          bkgCur.total > 0
            ? Math.round(
                (
                  bkgCur.cancelled /
                  bkgCur.total
                ) *
                1000
              ) / 10
            : 0,

        cancellationRatePrev:
          bkgPrev.total > 0
            ? Math.round(
                (
                  bkgPrev.cancelled /
                  bkgPrev.total
                ) *
                1000
              ) / 10
            : 0,

        collectionsPerAvailableRoomNight,

        occupiedRooms:
          Number(
            occupiedRoomCur.occupiedRooms ||
            0
          ),

        soldRoomNights,
        availableRoomNights,
        collectionsPerSoldRoomNight,

        totalRoomsCount:
          totalRooms,
      };
    stats.cancellationRateChangePp = Math.round((stats.cancellationRate - stats.cancellationRatePrev) * 10) / 10;

    // ---- Revenue by room type (within range) ----
    const [revByRoomRows] = await db.query(
      `SELECT r.room_type AS label,
              COALESCE(SUM(CASE WHEN p.transaction_type='payment' THEN p.amount WHEN p.transaction_type='refund' THEN -p.amount ELSE 0 END),0) AS revenue
       FROM payments p
       JOIN bookings b ON p.booking_id=b.booking_id AND b.hotel_id=p.hotel_id
       JOIN rooms r ON b.room_id=r.room_id AND r.hotel_id=b.hotel_id
       WHERE p.hotel_id=? AND p.payment_status='success'
         AND UNIX_TIMESTAMP(p.payment_date) >= ? AND UNIX_TIMESTAMP(p.payment_date) < ?
       GROUP BY r.room_type
       ORDER BY revenue DESC`,
      [hotelId, ...boundsFor(rangeStart, rangeEnd)]
    );
    const revByRoomTotal = revByRoomRows.reduce((s, r) => s + Number(r.revenue), 0) || 1;
    const revenueByRoom = revByRoomRows.map((r, i) => ({
      label: r.label,
      pct: Math.round((Number(r.revenue) / revByRoomTotal) * 1000) / 10,
      color: colorFor(r.label, i, ROOM_TYPE_COLORS),
    }));

      // ---- Booked overnight occupancy by CURRENT room type ----
      //
      // Numerator   = sold overnight room-nights for bookings
      //               currently associated with that room type.
      //
      // Denominator = room inventory of that type * days in range.
      //
      // booking_room_history is deliberately not used for financial
      // or room-night multiplication here.
      const [roomTypes] = await db.query(
        `SELECT DISTINCT room_type
         FROM rooms
         WHERE hotel_id=?`,
        [hotelId]
      );

      const occupancyByRoom = [];

      for (const rt of roomTypes) {

        const [[totalOfType]] =
          await db.query(
            `SELECT COUNT(*) AS cnt
             FROM rooms
             WHERE hotel_id=?
               AND room_type=?`,
            [
              hotelId,
              rt.room_type,
            ]
          );


        const [[soldOfType]] =
          await db.query(
            `
              SELECT
                COALESCE(
                  SUM(
                    GREATEST(
                      0,

                      DATEDIFF(
                        LEAST(
                          DATE(b.check_out),

                          DATE_ADD(
                            ?,
                            INTERVAL 1 DAY
                          )
                        ),

                        GREATEST(
                          DATE(b.check_in),
                          ?
                        )
                      )
                    )
                  ),

                  0
                ) AS soldRoomNights

              FROM bookings b

              INNER JOIN rooms r
                ON r.hotel_id =
                   b.hotel_id

               AND r.room_id =
                   b.room_id

              WHERE b.hotel_id = ?

                AND r.room_type = ?

                AND b.stay_type =
                    'overnight'

                AND b.booking_status IN (
                  'confirmed',
                  'checked_in',
                  'checked_out'
                )

                AND DATE(b.check_in) <
                    DATE_ADD(
                      ?,
                      INTERVAL 1 DAY
                    )

                AND DATE(b.check_out) >
                    ?
            `,
            [
              rangeEnd,
              rangeStart,
              hotelId,
              rt.room_type,
              rangeEnd,
              rangeStart,
            ]
          );


        const availableRoomNightsOfType =
          Number(
            totalOfType.cnt ||
            0
          ) *
          daysInRange;


        const soldRoomNightsOfType =
          Number(
            soldOfType.soldRoomNights ||
            0
          );


        occupancyByRoom.push({
          label:
            rt.room_type,

          pct:
            availableRoomNightsOfType > 0

              ? Math.round(
                  (
                    soldRoomNightsOfType /
                    availableRoomNightsOfType
                  ) *
                  1000
                ) / 10

              : 0,
        });
      }


      occupancyByRoom.sort(
        (a, b) =>
          b.pct -
          a.pct
      );

    // ---- Booking status breakdown (replaces the old hardcoded "channels" card —
    // there's no source/channel column in `bookings` to compute real channel data from) ----
    const [statusRows] = await db.query(
      `SELECT booking_status AS label, COUNT(*) AS cnt
       FROM bookings
       WHERE hotel_id=? AND DATE(check_in) BETWEEN ? AND ?
       GROUP BY booking_status
       ORDER BY cnt DESC`,
      [hotelId, rangeStart, rangeEnd]
    );
    const statusTotal = statusRows.reduce((s, r) => s + r.cnt, 0) || 1;
    const bookingStatusBreakdown = statusRows.map((r, i) => ({
      label: r.label,
      pct: Math.round((r.cnt / statusTotal) * 1000) / 10,
      color: colorFor(r.label, i, STATUS_COLORS),
    }));

    // ---- Monthly performance summary — always the last 6 calendar months,
    // regardless of the daily/weekly/monthly period toggle (the table is
    // inherently a monthly view). ----
    const monthlySummary = [];
    for (let i = 5; i >= 0; i--) {
      const d = anchorDate;
      const mStart = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
      const mEnd = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i + 1, 0));
      const sStart = fmt(mStart), sEnd = fmt(mEnd);
      const daysInMonth = mEnd.getUTCDate();

      const [[mRev]] = await db.query(
        `SELECT COALESCE(SUM(CASE WHEN transaction_type='payment' THEN amount WHEN transaction_type='refund' THEN -amount ELSE 0 END),0) AS revenue
         FROM payments
         WHERE hotel_id=? AND payment_status='success' AND UNIX_TIMESTAMP(payment_date) >= ? AND UNIX_TIMESTAMP(payment_date) < ?`,
        [hotelId, ...boundsFor(sStart, sEnd)]
      );
      const [[mBkg]] = await db.query(
        `SELECT COUNT(*) AS cnt FROM bookings WHERE hotel_id=? AND DATE(check_in) BETWEEN ? AND ?`,
        [hotelId, sStart, sEnd]
      );
        const [[mSold]] =
          await db.query(
            soldRoomNightsQuery,
            [
              sEnd,
              sStart,
              hotelId,
              sEnd,
              sStart,
            ]
          );


        const mSoldRoomNights =
          Number(
            mSold.soldRoomNights ||
            0
          );


        const mAvailableRoomNights =
          totalRooms *
          daysInMonth;


        const mNetCollections =
          Number(
            mRev.revenue ||
            0
          );


        const mOccPct =
          mAvailableRoomNights > 0

            ? Math.round(
                (
                  mSoldRoomNights /
                  mAvailableRoomNights
                ) *
                1000
              ) / 10

            : 0;


        const mCollectionsPerSoldRoomNight =
          mSoldRoomNights > 0

            ? Math.round(
                mNetCollections /
                mSoldRoomNights
              )

            : 0;


        const mCollectionsPerAvailableRoomNight =
          mAvailableRoomNights > 0

            ? Math.round(
                mNetCollections /
                mAvailableRoomNights
              )

            : 0;

      monthlySummary.push({
        month: mStart.toLocaleDateString('en-IN', { timeZone: 'UTC', month: 'short', year: 'numeric' }),
        netCollections: mNetCollections,
        occ: mOccPct,
        collectionsPerSoldRoomNight: mCollectionsPerSoldRoomNight,
        collectionsPerAvailableRoomNight: mCollectionsPerAvailableRoomNight,
        bookings: mBkg.cnt,
      });
    }

    // ---- Revenue forecast: simple average-growth-rate projection off the
    // actual revenueTrend series. This is a naive linear-growth estimate, not
    // a real forecasting model — good enough for a rough trend line, not for
    // financial planning. ----
    const growthRates = [];
    for (let i = 1; i < revenueTrend.length; i++) {
      const prev = revenueTrend[i - 1].thisPeriod;
      const curr = revenueTrend[i].thisPeriod;
      if (prev > 0) growthRates.push((curr - prev) / prev);
    }
    const avgGrowth = growthRates.length ? growthRates.reduce((a, b) => a + b, 0) / growthRates.length : 0;

    const forecast = revenueTrend.map((r) => ({ label: r.label, actual: r.thisPeriod, forecast: r.thisPeriod }));
    let lastVal = revenueTrend.length ? revenueTrend[revenueTrend.length - 1].thisPeriod : 0;
    const futLabels = customRange ? [] : futureLabels(period, count, buckets[buckets.length - 1]);
    futLabels.forEach((label) => {
      lastVal = Math.max(0, Math.round(lastVal * (1 + avgGrowth)));
      forecast.push({ label, actual: null, forecast: lastVal });
    });

    // ---- Insights, generated from the numbers above instead of hardcoded text ----
    const insights = [];
    insights.push({
      type: stats.netCollectionsChangePct >= 0 ? 'up' : 'down',
      text: `Net collections are ${stats.netCollectionsChangePct >= 0 ? 'up' : 'down'} by ${Math.abs(stats.netCollectionsChangePct)}% compared to the previous period.`,
    });
    insights.push({
      type: stats.occupancyRateChangePct >= 0 ? 'up' : 'down',
      text: `Occupancy rate ${stats.occupancyRateChangePct >= 0 ? 'improved' : 'declined'} by ${Math.abs(stats.occupancyRateChangePct)}% compared to the previous period.`,
    });
    if (revenueByRoom.length) {
      insights.push({ type: 'top', text: `${revenueByRoom[0].label}s account for the highest net collections (${revenueByRoom[0].pct}% of total).` });
    }
    insights.push({
      type: stats.cancellationRateChangePp >= 0 ? 'down' : 'up',
      text: `Cancellation rate is ${stats.cancellationRate}%, ${stats.cancellationRateChangePp >= 0 ? 'up' : 'down'} ${Math.abs(stats.cancellationRateChangePp)} points from the previous period.`,
    });

    // ============================================================
    // ---- Staff overview ----
    // ============================================================
    const [[staffCountRow]] = await db.query(
      `SELECT COUNT(*) AS total,
              SUM(status='Active') AS active,
              SUM(status='On Leave') AS onLeave
       FROM staff WHERE hotel_id=?`,
      [hotelId]
    );
    const totalStaff = staffCountRow.total || 0;

    const [deptRows] = await db.query(
      `SELECT department AS label, COUNT(*) AS cnt
       FROM staff WHERE hotel_id=?
       GROUP BY department ORDER BY cnt DESC`,
      [hotelId]
    );
    const deptTotal = deptRows.reduce((s, r) => s + r.cnt, 0) || 1;
    const staffByDept = deptRows.map((r, i) => ({
      label: r.label,
      pct: Math.round((r.cnt / deptTotal) * 1000) / 10,
      color: colorFor(r.label, i, {}),
    }));

    // Attendance trend — same buckets as revenue/booking trend.
    // Rate = present-days / (totalStaff * days-in-bucket), mirroring the
    // occupancy-overlap-ratio pattern already used for rooms.
    const attendanceTrend = [];
    for (const b of buckets) {
      const bucketDays = Math.round((new Date(b.end) - new Date(b.start)) / 86400000) + 1;
      const [[att]] = await db.query(
        `SELECT SUM(status='present') AS present
         FROM attendance
         WHERE hotel_id=? AND attendance_date BETWEEN ? AND ?`,
        [hotelId, b.start, b.end]
      );
      const expected = totalStaff * bucketDays;
      const rate = expected > 0 ? Math.round(((att.present || 0) / expected) * 1000) / 10 : 0;
      attendanceTrend.push({ label: b.label, count: rate });
    }

    // Attendance status breakdown within the selected range
    const [attStatusRows] = await db.query(
      `SELECT status AS label, COUNT(*) AS cnt
       FROM attendance
       WHERE hotel_id=? AND attendance_date BETWEEN ? AND ?
       GROUP BY status ORDER BY cnt DESC`,
      [hotelId, rangeStart, rangeEnd]
    );
    const attStatusTotal = attStatusRows.reduce((s, r) => s + r.cnt, 0) || 1;
    const attendanceStatusBreakdown = attStatusRows.map((r, i) => ({
      label: r.label,
      pct: Math.round((r.cnt / attStatusTotal) * 1000) / 10,
      color: colorFor(r.label, i, ATT_STATUS_COLORS),
    }));

    // Staff monthly summary — last 6 calendar months, same shape as
    // monthlySummary above. totalStaff is current headcount (no historical
    // snapshot table exists, so this is a simplification — flag if you add one).
    const staffMonthlySummary = [];
    for (let i = 5; i >= 0; i--) {
      const d = anchorDate;
      const mStart = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
      const mEnd = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i + 1, 0));
      const sStart = fmt(mStart), sEnd = fmt(mEnd);
      const daysInMonth = mEnd.getUTCDate();
      const [[mAtt]] = await db.query(
        `SELECT SUM(status='present') AS present
         FROM attendance
         WHERE hotel_id=? AND attendance_date BETWEEN ? AND ?`,
        [hotelId, sStart, sEnd]
      );
      const expected = totalStaff * daysInMonth;
      staffMonthlySummary.push({
        month: mStart.toLocaleDateString('en-IN', { timeZone: 'UTC', month: 'short', year: 'numeric' }),
        totalStaff,
        attendanceRate: expected > 0 ? Math.round(((mAtt.present || 0) / expected) * 1000) / 10 : 0,
      });
    }

    // Attendance rate for the current range (for the insight line + a stat)
    const [[rangeAtt]] = await db.query(
      `SELECT SUM(status='present') AS present
       FROM attendance
       WHERE hotel_id=? AND attendance_date BETWEEN ? AND ?`,
      [hotelId, rangeStart, rangeEnd]
    );
    const staffAttendanceRate = totalStaff > 0
      ? Math.round(((rangeAtt.present || 0) / (totalStaff * daysInRange)) * 1000) / 10
      : 0;

    const staffInsights = [];
    if (staffByDept.length) {
      staffInsights.push({ type: 'top', text: `${staffByDept[0].label} has the largest headcount (${staffByDept[0].pct}% of staff).` });
    }
    staffInsights.push({
      type: staffAttendanceRate >= 90 ? 'up' : 'down',
      text: `Attendance rate for the selected period is ${staffAttendanceRate}%.`,
    });
    if (staffCountRow.onLeave > 0) {
      staffInsights.push({ type: 'target', text: `${staffCountRow.onLeave} staff member(s) currently on leave.` });
    }

    const staffOverview = {
      totalStaff,
      activeStaff: staffCountRow.active || 0,
      onLeaveStaff: staffCountRow.onLeave || 0,
      attendanceRate: staffAttendanceRate,
      staffByDept,
      attendanceTrend,
      attendanceStatusBreakdown,
      staffMonthlySummary,
      insights: staffInsights,
    };

    res.status(200).json({
      success: true,
      data: {
        period,
        rangeLabel: `${rangeStart} to ${rangeEnd}`,
        rangeStart,
        rangeEnd,
        isCustomRange: Boolean(customRange),
        monthlySummaryScope: 'Last 6 calendar months ending in selected anchor month',
        stats,
        revenueTrend,
        revenueByRoom,
        occupancyByRoom,
        bookingTrend,
        bookingStatusBreakdown,
        monthlySummary,
        forecast,
        insights,
        staffOverview,
      },
    });
  } catch (err) {
    console.error('getReportsOverview error:', err);
    res.status(500).json({ success: false, message: 'Server error fetching reports' });
  }
};

module.exports = { getReportsOverview };