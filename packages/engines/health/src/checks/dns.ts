import { lookup } from "node:dns/promises";
import type { Finding } from "../tipos.ts";

export interface DnsCheckResult {
  resolved: boolean;
  addresses: string[];
  findings: Finding[];
}

function failure(hostname: string, message: string): DnsCheckResult {
  return {
    resolved: false,
    addresses: [],
    findings: [
      {
        severity: "CRITICAL",
        category: "dns",
        title: "Falha na resolução de DNS",
        description: message,
        suggestion: "Verificar registros DNS (A/AAAA) e a configuração do domínio.",
      },
    ],
  };
}

/**
 * Uses `dns.lookup` (the OS resolver, same path `fetch`/browsers use) rather than
 * `dns.resolve4/resolve6` (a separate c-ares-based resolution path) — the latter reported
 * false-positive failures on networks with unusual DNS setups (e.g. DoH, VPNs, some
 * corporate resolvers) even when the site was perfectly reachable over HTTP.
 */
export async function checkDns(hostname: string): Promise<DnsCheckResult> {
  try {
    const addresses = await lookup(hostname, { all: true });
    if (addresses.length === 0) {
      return failure(hostname, `Nenhum endereço IP foi encontrado para ${hostname}.`);
    }
    return { resolved: true, addresses: addresses.map((a) => a.address), findings: [] };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return failure(hostname, `Erro ao resolver ${hostname}: ${message}`);
  }
}
