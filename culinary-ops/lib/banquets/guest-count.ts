/**
 * Guest counts are stored as 0 until someone enters them. Show that as "not
 * entered" rather than a real zero, and never infer covers from dish quantities.
 */
export function guestLabel(count: number, unit = "guests") {
  return count > 0 ? `${count.toLocaleString("en-US")} ${unit}` : `${unit} not entered`;
}
