const PAGE_BYTES = 6144;
/** All of the Flex memory. */
const PAGES = 14602;

/**
 * What a sample takes in Flex memory, from the size of its audio data in the file. The device
 * holds 2 bytes a sample whatever the file, 3 for a 24-bit one when FLEX FORMAT is 24-BIT, and
 * hands out whole pages.
 */
export function flexMemoryBytes(pcmBytes: number, bitDepth: number | null | undefined, flex24: boolean): number {
  const inFile = Math.ceil((bitDepth ?? 16) / 8);
  const inMemory = inFile > 2 && flex24 ? 3 : 2;
  return Math.ceil((pcmBytes / inFile) * inMemory / PAGE_BYTES) * PAGE_BYTES;
}

/**
 * The longest RESERVE LENGTH the device offers, in seconds. Each recorder gets whole pages, and
 * records stereo at 44.1 kHz.
 */
export function maxReserveSeconds(recorders: number, record24bit: boolean): number {
  if (recorders === 0) return 0;
  const bytesPerSecond = 44100 * 2 * (record24bit ? 3 : 2);
  return Math.floor(Math.floor(PAGES / recorders) * PAGE_BYTES / bytesPerSecond);
}
