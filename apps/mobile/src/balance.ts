/** The scans left line. A failed read is never shown as a zero, and a paused app does not show a balance it cannot spend. */
export function balanceView(entitlement: { totalRemaining: number } | null, unavailable: boolean, scansOpen: boolean): { text: string; known: boolean } {
  if (!entitlement || unavailable) return { text: "Your balance is unavailable right now. The service did not answer.", known: false };
  if (!scansOpen) return { text: "Scanning is paused, so no scan can be used right now.", known: true };
  const n = entitlement.totalRemaining;
  return { text: `${n} ${n === 1 ? "scan" : "scans"} left`, known: true };
}
