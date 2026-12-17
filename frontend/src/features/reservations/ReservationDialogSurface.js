import React, { useEffect, useRef } from "react";

function focusableControls(dialog) {
  return Array.from(dialog.querySelectorAll(
    "a[href], button, input, select, textarea, [tabindex]"
  )).filter(element =>
    element.tabIndex >= 0 &&
    !element.matches(":disabled") &&
    !element.closest('[hidden], [inert], [aria-hidden="true"]') &&
    element.getClientRects().length > 0
  );
}

export default function ReservationDialogSurface({ as: Tag = "div", children, ...props }) {
  const dialogRef = useRef(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    const opener = document.activeElement;
    const bodyStyle = document.body.style;
    const previousOverflow = bodyStyle.overflow;

    bodyStyle.overflow = "hidden";
    dialog.focus();

    function handleKeyDown(event) {
      if (event.defaultPrevented) return;
      // Dialogs can open another dialog above this one.
      const active = document.activeElement;
      if (active?.closest('[aria-modal="true"]') !== dialog) return;

      if (event.key === "Escape") {
        const close = dialog.querySelector("button[data-reservation-dismiss]");
        if (close && !close.matches(":disabled")) {
          event.preventDefault();
          close.click();
        }
        return;
      }

      if (event.key !== "Tab") return;
      const controls = focusableControls(dialog);
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (!controls.includes(active) || active === (event.shiftKey ? first : last)) {
        event.preventDefault();
        const target = event.shiftKey ? last : first;
        (target || dialog).focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      bodyStyle.overflow = previousOverflow;
      if (opener?.isConnected && typeof opener.focus === "function") {
        opener.focus();
      }
    };
  }, []);

  return <Tag {...props} ref={dialogRef} tabIndex={-1}>{children}</Tag>;
}
