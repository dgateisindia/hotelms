const STEPS = [
  {
    id: 1,
    label: "Guest",
  },
  {
    id: 2,
    label: "Stay & Rooms",
  },
  {
    id: 3,
    label: "Booking Details",
  },
  {
    id: 4,
    label: "Review",
  },
];


function BookingDeskStepper({
  step,
  completeIcon,
}) {
  return (
<div className="booking-desk-steps" role="group" aria-label="Reservation progress">

        {STEPS.map(
          (
            item
          ) => (
            <div
              key={
                item.id
              }
              aria-current={item.id === step ? "step" : undefined}
              className={
                [
                  "booking-desk-step",

                  item.id ===
                  step
                    ? "booking-desk-step--active"
                    : "",

                  item.id <
                  step
                    ? "booking-desk-step--complete"
                    : "",
                ]
                  .filter(
                    Boolean
                  )
                  .join(" ")
              }
            >

              <span className="booking-desk-step__number" aria-hidden="true">

                {item.id <
                step ? (
                  completeIcon
                ) : (
                  item.id
                )}

              </span>


              <span className="booking-desk-step__label">
                {item.label}
              </span>

            </div>
          )
        )}

      </div>
  );
}

export default BookingDeskStepper;
