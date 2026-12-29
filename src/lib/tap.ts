/** A second tap this soon after one is taken for the same. */
const DOUBLE_TAP_MS = 400;

/**
 * Whether a tap at `at` repeats the one counted at `before`. Both are the time stamps of the events: when they
 * were made, however late a busy page handles them, on a clock that is never set back.
 */
export const isRepeatTap = (at: number, before = -Infinity) => at - before < DOUBLE_TAP_MS;
