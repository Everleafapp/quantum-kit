/**
 * A Leaf Vault's secret is 32 bytes. Apps show it as a 24-word BIP-39 recovery phrase whose entropy IS the seed (no
 * PBKDF2 stretching, no passphrase): 24 words carry exactly 256 bits. Keep the phrase offline; anyone with it can
 * sign for the vault. One phrase belongs to one vault.
 */
import { entropyToMnemonic, generateMnemonic, mnemonicToEntropy, validateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import { bytes32, type BytesLike } from "../bytes.js";

export const normalizePhrase = (p: string): string => String(p ?? "").normalize("NFKD").toLowerCase().trim().split(/\s+/).join(" ");

/** A fresh 24-word phrase from the platform's secure random source. */
export function newPhrase(): string {
  return generateMnemonic(wordlist, 256);
}

export function isPhrase(p: string): boolean {
  const n = normalizePhrase(p);
  return n.split(" ").length === 24 && validateMnemonic(n, wordlist);
}

/** The 32-byte seed of a 24-word phrase. Throws on anything else. */
export function phraseToSeed(p: string): Uint8Array {
  const n = normalizePhrase(p);
  if (!isPhrase(n)) throw new Error("not a valid 24-word recovery phrase");
  return mnemonicToEntropy(n, wordlist);
}

/** The 24-word phrase of a 32-byte seed. */
export function seedToPhrase(seed: BytesLike): string {
  return entropyToMnemonic(bytes32(seed), wordlist);
}
