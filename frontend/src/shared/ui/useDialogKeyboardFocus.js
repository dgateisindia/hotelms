import { useEffect } from "react";

export default function useDialogKeyboardFocus(dialogRef, open = true) {
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;

    const opener = document.activeElement;
    dialog.focus();

    function handleTab(event) {
      if (event.key !== "Tab" || event.defaultPrevented) return;

      const active = document.activeElement;
      if (active?.closest('[aria-modal="true"]') !== dialog) return;

      const controls = Array.from(dialog.querySelectorAll(
        "a[href], button, input, select, textarea, [tabindex]"
      )).filter(element =>
        element.tabIndex >= 0 &&
        !element.matches(":disabled") &&
        !element.closest('[hidden], [inert], [aria-hidden="true"]') &&
        element.getClientRects().length > 0
      );

      const first = controls[0];
      const last = controls[controls.length - 1];
      const boundary = event.shiftKey ? first : last;

      if (!controls.includes(active) || active === boundary) {
        event.preventDefault();
        const target = event.shiftKey ? last : first;
        (target || dialog).focus();
      }
    }

    document.addEventListener("keydown", handleTab);
    return () => {
      document.removeEventListener("keydown", handleTab);
      if (opener?.isConnected && typeof opener.focus === "function") {
        opener.focus();
      }
    };
  }, [dialogRef, open]);
}
