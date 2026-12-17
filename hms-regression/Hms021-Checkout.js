require("dotenv").config({ quiet: true });
const assert = require("node:assert/strict");
const { randomInt } = require("node:crypto");

const database = "hotelmstwo_hms070_restore_1d30aa021c";
const hotelId = 5;

async function invoke(label, handler, request) {
  const reply = {};
  await handler(request, {
    status(value) { reply.status = value; return this; },
    json(value) { reply.body = value; return this; }
  });
  console.log(`${label} | HTTP ${reply.status} | ${reply.body?.code || "-"} | ${reply.body?.message || "-"}`);
  return reply;
}

async function main() {
  assert.equal(process.env.DB_NAME, database, "Expected the HMS restore database.");
  assert.ok(["127.0.0.1", "localhost", "::1"].includes(process.env.DB_HOST?.trim()),
    "Expected a local database.");

  const config = require("./config/db");
  const db = config.promisePool;

  try {
    const connection = await db.getConnection();
    try {
      const [[target]] = await connection.query(`
        SELECT DATABASE() AS dbName,
               DATE_FORMAT(NOW() - INTERVAL 1 MINUTE, '%Y-%m-%d %H:%i:%s') AS checkIn,
               DATE_FORMAT(NOW() + INTERVAL 1 DAY, '%Y-%m-%d %H:%i:%s') AS checkOut
      `);
      assert.equal(target.dbName, database, "Connected to the wrong database.");
      await connection.beginTransaction();

      const query = connection.query.bind(connection);
      const execute = connection.execute.bind(connection);
      const [[admin]] = await execute(`
        SELECT admin_id FROM admins WHERE hotel_id = ? AND status = 'active'
        ORDER BY admin_id LIMIT 1
      `, [hotelId]);
      assert.ok(admin, "No active hotel 5 admin found in the restored database.");

      const [rooms] = await execute(`
        SELECT room_id, room_number FROM rooms
        WHERE hotel_id = ? AND status = 'available' AND capacity >= 1
          AND price_per_night > 0
        ORDER BY room_id
      `, [hotelId]);
      if (rooms.length === 0) {
        const [[candidate]] = await execute(`
          SELECT r.room_id, r.room_number, h.housekeeping_task_id, h.task_status
          FROM rooms r
          LEFT JOIN housekeeping_tasks h
            ON h.hotel_id = r.hotel_id AND h.room_id = r.room_id
           AND h.active_slot = 1
          WHERE r.hotel_id = ? AND r.status = 'cleaning'
            AND r.capacity >= 1 AND r.price_per_night > 0
            AND (h.housekeeping_task_id IS NULL
                 OR h.task_status IN ('pending', 'in_progress'))
            AND NOT EXISTS (
              SELECT 1 FROM maintenance_tasks m
              WHERE m.hotel_id = r.hotel_id AND m.room_id = r.room_id
                AND m.active_slot = 1
            )
          ORDER BY r.room_id LIMIT 1 FOR UPDATE
        `, [hotelId]);
        assert.ok(candidate, "No available room or eligible cleaning room for hotel 5 in the restored database.");

        const {
          createRecoveryCleaningTaskWithConnection,
          startHousekeepingTaskWithConnection,
          completeHousekeepingTaskWithConnection
        } = require("./services/housekeeping/housekeepingService");

        const adminId = Number(admin.admin_id);
        const roomId = Number(candidate.room_id);
        let taskId = Number(candidate.housekeeping_task_id);
        let taskStatus = candidate.task_status;

        if (!taskId) {
          const created = await createRecoveryCleaningTaskWithConnection(connection, {
            hotelId, adminId, roomId, notes: "Checkout regression fixture"
          });
          taskId = Number(created.task?.housekeepingTaskId);
          assert.ok(Number.isSafeInteger(taskId) && taskId > 0, "Missing recovery task ID.");
          taskStatus = "pending";
        }

        if (taskStatus === "pending") {
          await startHousekeepingTaskWithConnection(connection, { hotelId, adminId, taskId });
        }
        await completeHousekeepingTaskWithConnection(connection, { hotelId, adminId, taskId });

        const [[prepared]] = await execute(
          "SELECT status FROM rooms WHERE hotel_id = ? AND room_id = ?",
          [hotelId, roomId]
        );
        assert.equal(prepared?.status, "available", "Housekeeping did not release the test room.");
        console.log(`Fixture | room=${candidate.room_number} | prepared through housekeeping`);
        rooms.push(candidate);
      }

      const testConnection = {
        query,
        execute,
        beginTransaction: () => query("SAVEPOINT hms_checkout"),
        commit: () => query("RELEASE SAVEPOINT hms_checkout"),
        rollback: () => query("ROLLBACK TO SAVEPOINT hms_checkout"),
        release() {}
      };

      let addBooking, checkInBooking, checkoutBooking;
      config.promisePool = { query, execute, getConnection: async () => testConnection };
      try {
        ({ addBooking } = require("./controllers/booking/bookingCreateController"));
        ({ checkInBooking, checkoutBooking } =
          require("./controllers/booking/bookingLifecycleController"));
      } finally {
        config.promisePool = db;
      }

      const dbUser = { hotelId, adminId: Number(admin.admin_id) };
      const phone = `6${String(randomInt(1_000_000_000)).padStart(9, "0")}`;
      let bookingId;

      for (const room of rooms) {
        const created = await invoke("Create", addBooking, {
          dbUser,
          body: {
            guest_name: "HMS Checkout Regression",
            phone,
            room_id: Number(room.room_id),
            check_in: target.checkIn,
            check_out: target.checkOut,
            stay_type: "overnight",
            booking_status: "confirmed",
            total_guests: 1,
            initial_payment: { mode: "full", payment_method: "cash" }
          }
        });
        if (created.status === 409 && created.body?.code === "ROOM_BOOKING_CONFLICT") continue;
        assert.equal(created.status, 201, "Expected the booking to be created.");
        bookingId = Number(created.body?.booking_id);
        assert.ok(Number.isSafeInteger(bookingId) && bookingId > 0, "Missing booking ID.");
        break;
      }
      assert.ok(bookingId, "All available rooms conflict with the test stay.");

      const request = { dbUser, params: { id: String(bookingId) }, body: {} };
      assert.equal((await invoke("Check-in", checkInBooking, request)).status, 200);
      assert.equal((await invoke("Checkout", checkoutBooking, request)).status, 200);
      const repeat = await invoke("Repeat checkout", checkoutBooking, request);
      assert.equal(repeat.status, 409);
      assert.equal(repeat.body?.code, "BOOKING_ALREADY_CHECKED_OUT");

      const [[record]] = await execute(`
        SELECT b.booking_status, b.actual_check_out,
               (SELECT COUNT(*) FROM invoices i
                WHERE i.hotel_id = b.hotel_id AND i.booking_id = b.booking_id) AS invoice_count
        FROM bookings b
        WHERE b.hotel_id = ? AND b.booking_id = ?
      `, [hotelId, bookingId]);
      assert.equal(record?.booking_status, "checked_out");
      assert.ok(record.actual_check_out, "Missing checkout timestamp.");
      assert.equal(Number(record.invoice_count), 1, "Expected exactly one invoice.");

      await connection.rollback();
      const [[restored]] = await execute(`
        SELECT COUNT(*) AS booking_count FROM bookings
        WHERE hotel_id = ? AND booking_id = ?
      `, [hotelId, bookingId]);
      assert.equal(Number(restored.booking_count), 0, "Test booking remained after rollback.");

      console.log("PASS | HMS-021 | booking-to-checkout replay rejected | one invoice | fixture rolled back");
    } finally {
      try {
        await connection.rollback();
      } finally {
        connection.release();
      }
    }
  } finally {
    await db.end();
  }
}

main().catch(error => {
  console.error(`STOP | ${error.message}`);
  process.exitCode = 1;
});
