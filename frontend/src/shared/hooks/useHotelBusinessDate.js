import { useEffect, useMemo, useState } from "react";
import { useOutletContext } from "react-router-dom";

const defaultTimeZone = "Asia/Kolkata";

export function shiftCivilDate(date, days) {
  const value = new Date(date + "T00:00:00Z");
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

export default function useHotelBusinessDate() {
  const { selectedHotel } = useOutletContext() || {};
  const timeZone = selectedHotel?.timezone || defaultTimeZone;
  const formatter = useMemo(() => new Intl.DateTimeFormat("en-CA", {
    timeZone,
    calendar: "gregory",
    numberingSystem: "latn",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }), [timeZone]);
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const update = () => setNow(Date.now());
    const interval = setInterval(update, 60000);
    window.addEventListener("focus", update);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", update);
    };
  }, []);

  const parts = Object.fromEntries(
    formatter.formatToParts(now).map(({ type, value }) => [type, value])
  );
  return `${parts.year.padStart(4, "0")}-${parts.month}-${parts.day}`;
}
