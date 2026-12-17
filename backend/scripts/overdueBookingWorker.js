const { setTimeout: delay } = require("node:timers/promises");

async function reconcileHotel(pool, reconcile, hotelId) {
  const connection = await pool.getConnection();
  let locked = false;
  let transaction = false;
  let reusable = true;

  try {
    const [[lock]] = await connection.execute(
      "SELECT GET_LOCK(CONCAT('hms049:', DATABASE(), ':', ?), 0) AS acquired",
      [hotelId]
    );

    if (lock.acquired === 0) return { skipped: true };
    if (lock.acquired !== 1) throw new Error("Could not acquire reconciliation lock.");
    locked = true;

    await connection.beginTransaction();
    transaction = true;
    const result = await reconcile(connection, { hotelId });
    await connection.commit();
    transaction = false;
    return { skipped: false, result };
  } catch (error) {
    if (transaction) {
      try {
        await connection.rollback();
      } catch {
        reusable = false;
      }
    }
    throw error;
  } finally {
    if (locked && reusable) {
      try {
        const [[lock]] = await connection.execute(
          "SELECT RELEASE_LOCK(CONCAT('hms049:', DATABASE(), ':', ?)) AS released",
          [hotelId]
        );
        reusable = lock.released === 1;
      } catch {
        reusable = false;
      }
    }

    if (reusable) connection.release();
    else connection.destroy();
  }
}

async function runWorker() {
  require("dotenv").config({ quiet: true });

  if (process.env.HMS_OVERDUE_WORKER_ENABLED !== "1") {
    console.log("HMS-049 | worker disabled");
    return;
  }

  const hotelIds = [...new Set(
    (process.env.HMS_OVERDUE_WORKER_HOTEL_IDS || "")
      .split(",")
      .map(value => Number(value.trim()))
  )];
  if (hotelIds.some(id => !Number.isSafeInteger(id) || id < 1)) {
    throw new Error("Set HMS_OVERDUE_WORKER_HOTEL_IDS to the approved hotel IDs.");
  }

  const interval = Number(process.env.HMS_OVERDUE_WORKER_INTERVAL_MS || 60000);
  if (!Number.isSafeInteger(interval) || interval < 1000 || interval > 2147483647) {
    throw new Error("Invalid HMS_OVERDUE_WORKER_INTERVAL_MS.");
  }

  const { promisePool } = require("../config/db");
  const { reconcileOverdueBookingsWithConnection } = require("../services/bookingStatusService");
  const stop = new AbortController();
  const requestStop = () => stop.abort();
  process.once("SIGINT", requestStop);
  process.once("SIGTERM", requestStop);

  try {
    while (!stop.signal.aborted) {
      for (const hotelId of hotelIds) {
        if (stop.signal.aborted) break;

        try {
          const outcome = await reconcileHotel(
            promisePool, reconcileOverdueBookingsWithConnection, hotelId
          );
          if (outcome.skipped) {
            console.log(`HMS-049 | hotel ${hotelId} | skipped, lock held`);
          } else {
            console.log(`HMS-049 | hotel ${hotelId} | changed=${outcome.result.totalChanged ?? 0}`);
          }
        } catch (error) {
          console.error(`HMS-049 | hotel ${hotelId} | will retry | ${error.code || "RECONCILIATION_FAILED"}`);
        }
      }

      if (!stop.signal.aborted) {
        try {
          await delay(interval, undefined, { signal: stop.signal });
        } catch (error) {
          if (error.name !== "AbortError") throw error;
        }
      }
    }
  } finally {
    process.removeListener("SIGINT", requestStop);
    process.removeListener("SIGTERM", requestStop);
    await promisePool.end();
  }
}

module.exports = { reconcileHotel };

if (require.main === module) {
  runWorker().catch(error => {
    console.error(`STOP | HMS-049 | ${error.message}`);
    process.exitCode = 1;
  });
}