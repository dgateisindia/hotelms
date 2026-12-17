const { createHash } = require("node:crypto");

function requestHash(payload) {
  const canonical = JSON.stringify(payload ?? null, (_, value) => {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return Object.fromEntries(Object.keys(value).sort().map((key) => [key, value[key]]));
    }
    return value;
  });
  return createHash("sha256").update(canonical).digest();
}

const whereScope = "hotel_id = ? AND admin_id = ? AND idempotency_key = ?";

function scopeValues({ hotelId, adminId, key }) {
  return [hotelId, adminId, key];
}

function storageError(cause) {
  return Object.assign(new Error("Reservation retry storage is unavailable. Retry the same reservation."), {
    status: 503,
    code: "BOOKING_CREATION_IDEMPOTENCY_UNAVAILABLE",
    cause,
  });
}

async function claimBookingCreation(connection, scope, payload) {
  const values = scopeValues(scope);
  const hash = requestHash(payload);
  try {
    await connection.execute(
      `INSERT INTO booking_creation_idempotency
       (hotel_id, admin_id, idempotency_key, request_hash) VALUES (?, ?, ?, ?)`,
      [...values, hash]
    );
    return { kind: "claimed" };
  } catch (error) {
    if (error.code !== "ER_DUP_ENTRY") throw storageError(error);
  }

  try {
    const [[record]] = await connection.execute(
      `SELECT request_hash, response_body FROM booking_creation_idempotency
       WHERE ${whereScope} LOCK IN SHARE MODE`,
      values
    );
    if (!record?.response_body) throw new Error("Reservation retry record is incomplete.");
    if (!hash.equals(record.request_hash)) return { kind: "conflict" };
    return { kind: "replay", body: JSON.parse(record.response_body) };
  } catch (error) {
    throw storageError(error);
  }
}

async function completeBookingCreation(connection, scope, body) {
  try {
    const [result] = await connection.execute(
      `UPDATE booking_creation_idempotency SET response_body = ?
       WHERE ${whereScope} AND response_body IS NULL`,
      [JSON.stringify(body), ...scopeValues(scope)]
    );
    if (result.affectedRows !== 1) throw new Error("Reservation retry record was not completed.");
  } catch (error) {
    throw storageError(error);
  }
}

module.exports = { claimBookingCreation, completeBookingCreation };
