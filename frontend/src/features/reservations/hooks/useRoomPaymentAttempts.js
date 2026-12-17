import { useSyncExternalStore } from "react";
import { useAuth } from "@clerk/clerk-react";
import {
  getRoomPaymentAttempt,
  roomPaymentRevision,
  submitRoomPayment,
  subscribeToRoomPayments,
} from "../api/roomPaymentAttempts";

export default function useRoomPaymentAttempts() {
  const { sessionId } = useAuth();
  useSyncExternalStore(subscribeToRoomPayments, roomPaymentRevision);

  return {
    find: (booking) => getRoomPaymentAttempt(sessionId, booking),
    submit: (booking, fields) => submitRoomPayment(sessionId, booking, fields),
  };
}
