import {
  collectBookingPayment,
  createRoomPaymentPayload,
} from "./reservationFinancialApi";

const attempts = new Map();
const listeners = new Set();
let revision = 0;

export const roomPaymentRetryMessage =
  "Payment outcome is unconfirmed. Retry this same payment before starting another one.";

export function subscribeToRoomPayments(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function roomPaymentRevision() {
  return revision;
}

function updateAttempt(scope, attempt) {
  if (attempt) attempts.set(scope, attempt);
  else attempts.delete(scope);
  revision += 1;
  listeners.forEach((listener) => listener());
}

function attemptScope(sessionId, booking) {
  return JSON.stringify([sessionId, Number(booking?.booking_id)]);
}

export function getRoomPaymentAttempt(sessionId, booking) {
  return attempts.get(attemptScope(sessionId, booking));
}

export async function submitRoomPayment(sessionId, booking, fields) {
  if (!sessionId) throw new Error("Sign in again to confirm this payment.");

  const scope = attemptScope(sessionId, booking);
  const pending = attempts.get(scope);
  if (pending?.inFlight) return null;

  const attempt = {
    key: pending?.key || globalThis.crypto.randomUUID(),
    payload: pending?.payload || createRoomPaymentPayload(booking, fields),
    inFlight: true,
  };

  updateAttempt(scope, attempt);
  try {
    const response = await collectBookingPayment(booking.booking_id, attempt.payload, attempt.key);

    if (response.status !== 201 || response.data?.success !== true || !response.data?.data?.paymentId) {
      throw new Error("The payment response could not be confirmed.");
    }

    updateAttempt(scope, null);
    return response;
  } catch (error) {
    const knownRejection =
      (error.status === 400 && error.code !== "INVALID_REQUEST") ||
      (error.status === 409 &&
        error.code !== "IDEMPOTENCY_PAYLOAD_MISMATCH" &&
        error.code !== "RESOURCE_CONFLICT");

    updateAttempt(scope, knownRejection ? null : { ...attempt, inFlight: false });
    throw error;
  }
}
