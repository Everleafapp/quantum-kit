/**
 * Bitcoin address types and what each one shows of its key.
 *
 *   p2pk    the output script holds the public key itself: always exposed (early coinbase coins).
 *   p2pkh   "1..."  hash of the key; the key appears when the address spends.
 *   p2sh    "3..."  hash of a script; the script (and the keys in it) appear when it spends.
 *   p2wpkh  "bc1q..." (20-byte program) as p2pkh.
 *   p2wsh   "bc1q..." (32-byte program) as p2sh.
 *   p2tr    "bc1p..." the output key is in the address itself: always exposed.
 */
import { base58check, bech32, bech32m } from "@scure/base";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, concat, hexToBytes } from "../bytes.js";

export type BitcoinAddressType = "p2pk" | "p2pkh" | "p2sh" | "p2wpkh" | "p2wsh" | "p2tr";

export interface BitcoinAddress {
  type: BitcoinAddressType;
  network: "mainnet" | "testnet";
  /** The scriptPubKey this address pays to. */
  script: Uint8Array;
  /** True when the key is visible as soon as coins arrive (p2pk, p2tr); else only after the first spend. */
  alwaysExposed: boolean;
}

const b58c = base58check(sha256);

function witnessScript(version: number, program: Uint8Array): Uint8Array {
  return concat(new Uint8Array([version === 0 ? 0x00 : 0x50 + version, program.length]), program);
}

/** Parse a Bitcoin address, or a raw public key (33 or 65 bytes hex) for a p2pk output. Returns null if neither. */
export function parseBitcoinAddress(input: string): BitcoinAddress | null {
  const s = input.trim();
  // A raw public key: the p2pk "address".
  if (/^(0[23][0-9a-fA-F]{64}|04[0-9a-fA-F]{128})$/.test(s)) {
    const pk = hexToBytes(s);
    return { type: "p2pk", network: "mainnet", script: concat(new Uint8Array([pk.length]), pk, new Uint8Array([0xac])), alwaysExposed: true };
  }
  const lower = s.toLowerCase();
  if (/^(bc|tb|bcrt)1/.test(lower)) {
    if (s !== lower && s !== s.toUpperCase()) return null;
    for (const codec of [bech32, bech32m]) {
      try {
        const { prefix, words } = codec.decode(lower as `${string}1${string}`, 90);
        if (!words.length) return null;
        const version = words[0];
        const program = codec.fromWords(words.slice(1));
        // BIP-350: version 0 uses bech32, versions 1+ use bech32m.
        if ((version === 0) !== (codec === bech32)) continue;
        const network = prefix === "bc" ? "mainnet" : "testnet";
        if (version === 0 && program.length === 20) return { type: "p2wpkh", network, script: witnessScript(0, program), alwaysExposed: false };
        if (version === 0 && program.length === 32) return { type: "p2wsh", network, script: witnessScript(0, program), alwaysExposed: false };
        if (version === 1 && program.length === 32) return { type: "p2tr", network, script: witnessScript(1, program), alwaysExposed: true };
        return null;
      } catch {
        /* try the other codec */
      }
    }
    return null;
  }
  if (/^[1-9A-HJ-NP-Za-km-z]{25,35}$/.test(s)) {
    let raw: Uint8Array;
    try {
      raw = b58c.decode(s);
    } catch {
      return null;
    }
    if (raw.length !== 21) return null;
    const [v, h] = [raw[0], raw.subarray(1)];
    if (v === 0x00 || v === 0x6f) {
      return { type: "p2pkh", network: v ? "testnet" : "mainnet", script: concat(hexToBytes("76a914"), h, hexToBytes("88ac")), alwaysExposed: false };
    }
    if (v === 0x05 || v === 0xc4) return { type: "p2sh", network: v === 0x05 ? "mainnet" : "testnet", script: concat(hexToBytes("a914"), h, hexToBytes("87")), alwaysExposed: false };
  }
  return null;
}

export const isBitcoinAddress = (a: string): boolean => parseBitcoinAddress(a) !== null;

/** Esplora's script hash: sha256 of the scriptPubKey, hex (used for p2pk, which has no address form). */
export function scriptHash(script: Uint8Array): string {
  return bytesToHex(sha256(script)).slice(2);
}
