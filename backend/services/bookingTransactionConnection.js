function acquireBookingConnection(db) {
  return new Promise((resolve, reject) => {
    let expired = false;
    const timer = setTimeout(() => {
      expired = true;
      reject(new Error("Booking connection acquisition timed out"));
    }, 5000);
    Promise.resolve().then(() => db.getConnection()).then(connection => {
      clearTimeout(timer);
      if (expired) connection.release();
      else resolve(connection);
    }, error => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

function bookingDatabaseUnavailable(res) {
  return res.status(503).json({ success: false, code: "DATABASE_UNAVAILABLE", message: "The booking database is temporarily unavailable." });
}

module.exports = { acquireBookingConnection, bookingDatabaseUnavailable };
