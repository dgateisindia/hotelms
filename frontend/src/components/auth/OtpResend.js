import React, { useEffect, useRef, useState } from "react";

const COOLDOWN_SECONDS = 60;

export function useOtpResendCooldown() {
  const deadlineRef = useRef(0);
  const inFlightRef = useRef(false);
  const [deadline, setDeadline] = useState(0);
  const [secondsRemaining, setSecondsRemaining] = useState(0);
  const [resending, setResending] = useState(false);

  useEffect(() => {
    if (!deadline) return;

    const timer = window.setInterval(() => {
      const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setSecondsRemaining(seconds);
      if (seconds === 0) window.clearInterval(timer);
    }, 250);

    return () => window.clearInterval(timer);
  }, [deadline]);

  function startCooldown() {
    const nextDeadline = Date.now() + COOLDOWN_SECONDS * 1000;
    deadlineRef.current = nextDeadline;
    setDeadline(nextDeadline);
    setSecondsRemaining(COOLDOWN_SECONDS);
  }

  function beginResend() {
    if (inFlightRef.current || Date.now() < deadlineRef.current) return false;
    inFlightRef.current = true;
    setResending(true);
    return true;
  }

  function endResend() {
    inFlightRef.current = false;
    setResending(false);
  }

  return { resending, secondsRemaining, startCooldown, beginResend, endResend };
}

export function OtpResendButton({ className, cooldown, disabled, onClick }) {
  const { resending, secondsRemaining } = cooldown;
  const waiting = secondsRemaining > 0;
  let label = "Resend Code";
  let announcement = "You can request a new code.";
  if (resending) {
    label = "Sending...";
    announcement = "Sending a new code.";
  } else if (waiting) {
    label = `Resend in ${secondsRemaining}s`;
    announcement = "Please wait before requesting another code.";
  }

  return (
    <>
      <button
        type="button"
        className={className}
        onClick={onClick}
        disabled={disabled || resending || waiting}
      >
        {label}
      </button>
      <span className="sr-only" role="status">{announcement}</span>
    </>
  );
}
