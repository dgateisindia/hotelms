const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  readPaymentKey, claimRoomPayment, completeRoomPayment,
} = require("../backend/services/bookingPayments/roomPaymentIdempotency");

const key = "fa8bf8fb-a30a-478f-91b3-7b2bb9fd725b";
const scope = { hotelId: 2, adminId: 4, bookingId: 7, key };
const details = { amount: 100, method: "cash", stage: "advance", transactionId: null, notes: null };

test("room-payment keys accept UUID v4 and normalize casing", () => {
  assert.equal(readPaymentKey(key.toUpperCase()), key);
  for (const invalid of [undefined, "", [key], key + " ", key.replace("-4", "-1")]) {
    assert.equal(readPaymentKey(invalid), null);
  }
});

test("committed payment replays for the same payload and conflicts for changed details", async () => {
  let record;
  const connection = {
    async execute(sql, params) {
      assert.deepEqual(params.slice(0, 5), [2, 4, 7, "room_collect_payment", key]);
      if (sql.startsWith("INSERT")) {
        if (record) throw Object.assign(new Error("duplicate"), { code: "ER_DUP_ENTRY" });
        record = { request_hash_version: params[5], request_hash: params[6] };
        return;
      }
      assert.match(sql, /LOCK IN SHARE MODE/);
      return [[record]];
    },
  };
  assert.deepEqual(await claimRoomPayment(connection, scope, details), { kind: "claimed" });
  Object.assign(record, { response_status: 201, response_body: '{"data":{"paymentId":50}}' });
  assert.deepEqual(await claimRoomPayment(connection, scope, details), {
    kind: "replay", status: 201, body: { data: { paymentId: 50 } },
  });
  assert.deepEqual(await claimRoomPayment(connection, scope, { ...details, amount: 200 }), { kind: "conflict" });
});

test("retry storage errors and missing completion rows are surfaced as unavailable", async () => {
  const assertUnavailable = { status: 503, code: "PAYMENT_IDEMPOTENCY_UNAVAILABLE" };
  await assert.rejects(claimRoomPayment({
    async execute() { throw Object.assign(new Error("missing table"), { code: "ER_NO_SUCH_TABLE" }); },
  }, scope, details), assertUnavailable);
  await assert.rejects(completeRoomPayment({
    async execute() { return [{ affectedRows: 0 }]; },
  }, scope, 201, { data: { paymentId: 50 } }, 50), assertUnavailable);
});
