// node examples/scan.mjs <address>
import { scan, exposure } from "@everleaf/quantum-kit";

const address = process.argv[2];
if (!address) {
  console.error("usage: node examples/scan.mjs <address>");
  process.exit(64);
}
const r = await scan(address);
console.log(`${r.address} (${r.family}): ${r.exposure}. ${r.reason}`);
for (const c of r.chains) {
  const bal = c.balance === null ? "?" : exposure.formatUnits(c.balance, c.decimals);
  console.log(`  ${c.name.padEnd(18)} ${c.status.padEnd(8)} ${bal} ${c.symbol}${c.atRisk > 0n ? "  (at risk)" : ""}`);
}
