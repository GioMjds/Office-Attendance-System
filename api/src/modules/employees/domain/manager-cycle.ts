/**
 * True if assigning `employeeId` the manager whose ancestor chain (candidate
 * first, then candidate's manager, …) is `ancestors` would create a cycle —
 * including a pre-existing loop in the data (duplicate ids), which fails closed.
 * Self-assignment is checked by the caller first (distinct error code).
 */
export function createsManagerCycle(
  employeeId: string,
  ancestors: readonly string[],
): boolean {
  if (new Set(ancestors).size !== ancestors.length) return true;
  return ancestors.includes(employeeId);
}
