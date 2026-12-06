/**
 * Read a vault's public state over JSON-RPC: the counters a signer must respect (never sign below nextLeaf), the epoch
 * its digests use, and any pending guardian recovery. A vault that is not deployed yet reads as epoch 0, leaf 0.
 */
import { bytesToHex, type Hex } from "../bytes.js";
import { jsonRpc, type RpcOptions } from "../exposure/rpc.js";
import { RESERVED_START } from "../wots/params.js";
import { selector } from "./abi.js";

export interface VaultState {
  deployed: boolean;
  root: Hex | null;
  pubSeed: Hex | null;
  epoch: number;
  nextLeaf: number;
  nextReserved: number;
  guardianRoot: Hex | null;
  guardianEpoch: number;
  nextGuardianLeaf: number;
  pendingRoot: Hex | null;
  /** Unix seconds; 0 when nothing is pending. */
  recoveryReadyAt: number;
}

const GETTERS = ["root", "pubSeed", "epoch", "nextLeaf", "nextReserved", "guardianRoot", "guardianEpoch", "nextGuardianLeaf", "pendingRoot", "recoveryReadyAt"] as const;
const ZERO = "0x" + "00".repeat(32);

export async function readVault(rpcs: readonly string[], vault: string, o: RpcOptions = {}): Promise<VaultState> {
  if (!/^0x[0-9a-fA-F]{40}$/.test(vault)) throw new Error("not a vault address");
  const code = await jsonRpc<string>(rpcs, "eth_getCode", [vault, "latest"], o);
  if (!code || code === "0x") {
    return { deployed: false, root: null, pubSeed: null, epoch: 0, nextLeaf: 0, nextReserved: RESERVED_START, guardianRoot: null, guardianEpoch: 0, nextGuardianLeaf: 0, pendingRoot: null, recoveryReadyAt: 0 };
  }
  const v = await Promise.all(GETTERS.map((g) => jsonRpc<string>(rpcs, "eth_call", [{ to: vault, data: bytesToHex(selector(`${g}()`)) }, "latest"], o)));
  const get = (g: (typeof GETTERS)[number]) => v[GETTERS.indexOf(g)];
  const word = (g: (typeof GETTERS)[number]) => {
    const x = get(g);
    if (!/^0x[0-9a-fA-F]{64}$/.test(x)) throw new Error(`unexpected answer for ${g}(): not a Leaf Vault?`);
    return x.toLowerCase() as Hex;
  };
  const num = (g: (typeof GETTERS)[number]) => Number(BigInt(word(g)));
  const opt = (g: (typeof GETTERS)[number]) => (word(g) === ZERO ? null : word(g));
  return {
    deployed: true,
    root: opt("root"),
    pubSeed: opt("pubSeed"),
    epoch: num("epoch"),
    nextLeaf: num("nextLeaf"),
    nextReserved: num("nextReserved"),
    guardianRoot: opt("guardianRoot"),
    guardianEpoch: num("guardianEpoch"),
    nextGuardianLeaf: num("nextGuardianLeaf"),
    pendingRoot: opt("pendingRoot"),
    recoveryReadyAt: num("recoveryReadyAt"),
  };
}
