// See types.ts for where this folder is mirrored.
//
// Checks a G account address in full, checksum included, with no SDK: this
// folder imports nothing from outside itself, so a tool outside the wallet
// can run it too. The arithmetic is written without bitwise operators,
// which one of the two wallets' lint rules refuses.

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const BASE32_BITS = 5;
const ADDRESS_LENGTH = 56;
// A version byte, the 32-byte key and a 2-byte checksum.
const DECODED_LENGTH = 35;
const CHECKSUM_LENGTH = 2;
// The version byte of an ed25519 public key, which encodes as a leading G.
const ACCOUNT_ID_VERSION = 48;
const BYTE = 256;
const CRC_BITS = 16;
const CRC_TOP_BIT = 0x8000;
const CRC_SIZE = 0x10000;
const CRC_POLYNOMIAL = 0x1021;

const decodeBase32 = (value: string): number[] | null => {
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < value.length; i += 1) {
    const index = BASE32_ALPHABET.indexOf(value[i]);
    if (index === -1) {
      return null;
    }
    buffer = buffer * 2 ** BASE32_BITS + index;
    bits += BASE32_BITS;
    if (bits >= 8) {
      bits -= 8;
      // The top eight bits are a byte, and the rest wait for more.
      const rest = 2 ** bits;
      bytes.push(Math.floor(buffer / rest));
      buffer %= rest;
    }
  }
  return bytes;
};

// The exclusive or of two 16-bit numbers.
const xor16 = (a: number, b: number): number => {
  let result = 0;
  let place = 1;
  for (let bit = 0; bit < CRC_BITS; bit += 1) {
    if (Math.floor(a / place) % 2 !== Math.floor(b / place) % 2) {
      result += place;
    }
    place *= 2;
  }
  return result;
};

// CRC16-XMODEM, the checksum a Stellar address ends with.
const crc16 = (bytes: number[]): number => {
  let crc = 0;
  bytes.forEach((byte) => {
    crc = xor16(crc, byte * BYTE);
    for (let bit = 0; bit < 8; bit += 1) {
      const hasTopBit = crc >= CRC_TOP_BIT;
      crc = (crc * 2) % CRC_SIZE;
      if (hasTopBit) {
        crc = xor16(crc, CRC_POLYNOMIAL);
      }
    }
  });
  return crc;
};

// Whether a string is a G address a transaction can name: the right
// length and version, and a checksum that matches. A mistyped address
// fails here, where a pattern alone would let it through.
export const isAccountId = (value: string): boolean => {
  if (value.length !== ADDRESS_LENGTH) {
    return false;
  }
  const bytes = decodeBase32(value);
  if (
    !bytes ||
    bytes.length !== DECODED_LENGTH ||
    bytes[0] !== ACCOUNT_ID_VERSION
  ) {
    return false;
  }
  const payload = bytes.slice(0, DECODED_LENGTH - CHECKSUM_LENGTH);
  // The checksum's low byte comes first.
  const checksum = bytes[DECODED_LENGTH - 2] + bytes[DECODED_LENGTH - 1] * BYTE;
  return crc16(payload) === checksum;
};
