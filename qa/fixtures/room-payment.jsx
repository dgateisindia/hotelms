import React, { useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import CollectPaymentDialog from "../../frontend/src/features/reservations/actions/CollectPaymentDialog";
import {
  getRoomPaymentAttempt, roomPaymentRevision, submitRoomPayment, subscribeToRoomPayments,
} from "../../frontend/src/features/reservations/api/roomPaymentAttempts";

const booking = { booking_id: 54, booking_code: "QA-54", booking_status: "confirmed", outstanding_amount: 3000 };
const sessionId = "browser-test";

function Fixture() {
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("100");
  const [method, setMethod] = useState("cash");
  const [notes, setNotes] = useState("");
  const [transactionId, setTransactionId] = useState("");
  const [paymentId, setPaymentId] = useState(null);
  useSyncExternalStore(subscribeToRoomPayments, roomPaymentRevision);

  async function handleConfirm() {
    try {
      const result = await submitRoomPayment(sessionId, booking, {
        amount: Number(amount), method, notes, transactionId,
      });
      if (result) {
        setPaymentId(result.data.data.paymentId);
        setOpen(false);
      }
    } catch {
      // The dialog uses the retained attempt to display the retry action.
    }
  }

  return <>
    <button onClick={() => setOpen(true)}>Open payment</button>
    {paymentId && <output role="status">Payment {paymentId}</output>}
    <CollectPaymentDialog
      booking={open ? booking : null}
      amount={amount}
      method={method}
      transactionId={transactionId}
      notes={notes}
      onChangeAmount={setAmount}
      onChangeMethod={setMethod}
      onChangeNotes={setNotes}
      onChangeTransactionId={setTransactionId}
      pendingAttempt={getRoomPaymentAttempt(sessionId, booking)}
      onClose={() => setOpen(false)}
      onConfirm={handleConfirm}
    />
  </>;
}

createRoot(document.getElementById("root")).render(<Fixture />);
