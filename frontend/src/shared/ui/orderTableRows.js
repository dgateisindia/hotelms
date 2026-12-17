const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

export function orderTableRows(rows, field, order) {
  if (order !== "asc" && order !== "desc") return rows;

  const direction = order === "asc" ? 1 : -1;
  return [...rows].sort((left, right) => {
    const first = String(left[field] ?? "").trim();
    const second = String(right[field] ?? "").trim();
    if (!first || !second) return Number(!first) - Number(!second);
    return direction * collator.compare(first, second);
  });
}
