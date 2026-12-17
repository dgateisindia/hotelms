const bookingReferenceOrder = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

export function orderBookings(bookings, order) {
  if (order !== "reference-asc" && order !== "reference-desc") return bookings;

  const direction = order === "reference-asc" ? 1 : -1;
  return [...bookings].sort((left, right) => {
    const leftReference = String(left.booking_code ?? "").trim();
    const rightReference = String(right.booking_code ?? "").trim();
    if (!leftReference || !rightReference) {
      return Number(!leftReference) - Number(!rightReference);
    }
    return direction * bookingReferenceOrder.compare(leftReference, rightReference);
  });
}
