// The polling helper both browser harnesses hand to their check modules.
// Polls an expression until it is truthy. A number is the number of tries at
// 100 ms; an object sets tries, the interval, the timeout label, and settle,
// which resolves with the last value on timeout instead of throwing.
export function createWaitFor(js, sleep) {
  return async (expr, options = {}) => {
    const { tries = 60, interval = 100, label = 'timed out waiting for', settle = false } = typeof options === 'number' ? { tries: options } : options;
    let value;
    for (let i = 0; i < tries; i++) {
      value = await js(expr).catch(() => false);
      if (value) return value;
      await sleep(interval);
    }
    if (settle) return value;
    throw new Error(`${label} ${expr}`);
  };
}
