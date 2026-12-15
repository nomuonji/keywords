/** Read-only reconciliation immediately after a successful prepared-ref write.
 * A just-created ref can briefly return 404. Never repeat the write, retry an
 * authorization error, or accept a different SHA. Historical errors stay gated.
 */
export async function readWrittenPreparedRef(
  read: () => Promise<string>, expected: string,
  sleep: (ms: number) => Promise<void> = ms => new Promise(resolve => setTimeout(resolve, ms))
): Promise<string> {
  const delays = [250, 750, 1500];
  for (let attempt = 0; ; attempt++) {
    let actual: string;
    try {
      actual = await read();
    } catch (error) {
      if (!(error instanceof Error) || !/^GitHub 404 Not Found:/.test(error.message) || attempt >= delays.length) throw error;
      await sleep(delays[attempt]!);
      continue;
    }
    if (actual !== expected) throw Error(`Prepared ref readback mismatch: expected ${expected}, actual ${actual}`);
    return actual;
  }
}
