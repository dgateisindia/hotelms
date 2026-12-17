const { createHash } = require("node:crypto");

const operation = "room_collect_payment";
const hashVersion = 1;
const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const scopeColumns = "hotel_id, admin_id, booking_id, operation, idempotency_key";
const scopeFilter = "hotel_id = ? AND admin_id = ? AND booking_id = ? AND operation = ? AND idempotency_key = ?";

function readPaymentKey(header) {
  return typeof header === "string" && header.length === 36 && uuidV4.test(header)
    ? header.toLowerCase()
    : null;
}

function scopeValues({ hotelId, adminId, bookingId, key }) {
  return [hotelId, adminId, bookingId, operation, key];
}

function fingerprint({ amount, method, stage, transactionId, notes }) {
  // Keep the submitted details independent of mutable booking status and balance.
  const details = [amount, method, stage, transactionId, notes];
  const canonical = JSON.stringify(details, (_, value) => {
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return Object.fromEntries(Object.keys(value).sort().map((key) => [key, value[key]]));
    }

    return value;
  });

  return createHash("sha256").update(canonical).digest();
}

function storageError(cause) {
  return Object.assign(new Error("Payment retry storage is unavailable. Retry the same payment."), {
    status: 503,
    code: "PAYMENT_IDEMPOTENCY_UNAVAILABLE",
    cause,
  });
}

async function claimRoomPayment(connection, scope, details) {
  const hash = fingerprint(details);
  const values = scopeValues(scope);

  try {
    await connection.execute(
      `INSERT INTO payment_idempotency (${scopeColumns}, request_hash_version, request_hash)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [...values, hashVersion, hash]
    );
    return { kind: "claimed" };
  } catch (error) {
    if (error.code !== "ER_DUP_ENTRY") throw storageError(error);
  }

  try {
    // A locking read sees a competing request's commit after the unique-key wait.
    const [[record]] = await connection.execute(
      `SELECT request_hash_version, request_hash, response_status, response_body
       FROM payment_idempotency WHERE ${scopeFilter} LOCK IN SHARE MODE`,
      values
    );

    if (!record || !record.response_status || !record.response_body) {
      throw new Error("The stored room payment result is incomplete.");
    }

    if (record.request_hash_version !== hashVersion || !hash.equals(record.request_hash)) {
      return { kind: "conflict" };
    }

    return {
      kind: "replay",
      status: record.response_status,
      body: JSON.parse(record.response_body),
    };
  } catch (error) {
    throw storageError(error);
  }
}

async function completeRoomPayment(connection, scope, status, body, paymentId = null) {
  try {
    const [result] = await connection.execute(
      `UPDATE payment_idempotency SET payment_id = ?, response_status = ?, response_body = ?,
         completed_at = CURRENT_TIMESTAMP(6)
       WHERE ${scopeFilter} AND completed_at IS NULL`,
      [paymentId, status, JSON.stringify(body), ...scopeValues(scope)]
    );

    if (result.affectedRows !== 1) {
      throw new Error("The room payment claim was not completed.");
    }
  } catch (error) {
    throw storageError(error);
  }
}

module.exports = { readPaymentKey, claimRoomPayment, completeRoomPayment };
