const PAGE_BYTES = 6144;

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
