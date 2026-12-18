// GLOBAL CORRECTION (client instruction): no person's name may be
// permanently prefilled or hardcoded in any report sign-off section.
// These constants are intentionally EMPTY — every sign-off name/designation
// field starts blank for a new report and the user types the values
// manually. The constants are kept as exports (instead of deleting them)
// so the many `value || REVIEWED_BY_NAME` render-time fallbacks across the
// PDF / Word generators degrade to a blank cell instead of a hardcoded
// person name. Per-report values saved on individual reports always win.
export const REVIEWED_BY_NAME = "";
export const REVIEWED_BY_DESIGNATION = "";
