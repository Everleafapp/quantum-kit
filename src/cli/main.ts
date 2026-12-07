/**
 * quantum-kit: post-quantum tools for crypto wallets.
 *
 *   quantum-kit scan <address>      is the public key exposed, and how much is at risk?
 *   quantum-kit keygen --dir <dir>  a new vault phrase, tree and address
 *   quantum-kit sign --dir <dir>    sign a batch or a digest, once per leaf
 *   quantum-kit verify <bundle>     check a signature as the contract would
 *   quantum-kit check-destination   may funds go to this address as a safe place?
 */
import { scanCommand } from "./scan.js";
import { keygenCommand } from "./keygen.js";
import { signCommand } from "./sign.js";
import { verifyCommand } from "./verify.js";
import { guardCommand } from "./guard.js";
import { defaultIo, UsageError, type Io } from "./util.js";

export const HELP = `quantum-kit <command> [options]

Commands:
  scan <address>    is this wallet's public key on-chain, and what balance sits under it?
  keygen            make a Leaf Vault phrase, its tree of one-time keys and the vault address
  sign              sign a vault batch or a digest with the next unused one-time key
  verify <bundle>   check a signed bundle the way the vault contract does
  check-destination <address> --chain <c>
                    may funds go here as a safe place? (refuses vaults on chains without the factory)

Run "quantum-kit <command> --help" for a command's options.
Docs: https://github.com/Everleafapp/quantum-kit`;

const COMMANDS: Record<string, (argv: string[], io: Io) => Promise<number>> = {
  scan: scanCommand,
  keygen: (a, io) => keygenCommand(a, io),
  sign: (a, io) => signCommand(a, io),
  verify: verifyCommand,
  "check-destination": guardCommand,
};

export async function main(argv: string[], io: Io = defaultIo): Promise<number> {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === "help" || cmd === "--help" || cmd === "-h") return io.out(HELP), 0;
  const run = COMMANDS[cmd];
  if (!run) return io.err(`unknown command: ${cmd}\n\n${HELP}`), 64;
  try {
    return await run(rest, io);
  } catch (e) {
    if (e instanceof UsageError || (e as { code?: string })?.code?.startsWith?.("ERR_PARSE_ARGS")) return io.err(String((e as Error).message)), 64;
    io.err(`error: ${(e as Error)?.message ?? e}`);
    return 1;
  }
}
