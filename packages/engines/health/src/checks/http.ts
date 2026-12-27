import type { Finding } from "../tipos.ts";

export interface HttpCheckResult {
  reachable: boolean;
  statusCode?: number;
  latencyMs: number;
  findings: Finding[];
}

const REQUEST_TIMEOUT_MS = 10_000;
const SLOW_LATENCY_MS = 3_000;
const DEGRADED_LATENCY_MS = 1_000;

export async function checkHttp(url: string): Promise<HttpCheckResult> {
  const findings: Finding[] = [];
  const startedAt = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      redirect: "follow",
      headers: { "User-Agent": "NOXY-Sentinel-HealthEngine/1.0" },
    });
    const latencyMs = Date.now() - startedAt;

    if (response.status >= 500) {
      findings.push({
        severity: "CRITICAL",
        category: "availability",
        title: `Servidor retornou erro ${response.status}`,
        description: `A requisição para ${url} respondeu com status HTTP ${response.status}.`,
        suggestion: "Verificar logs do servidor de aplicação e do proxy/CDN.",
      });
    } else if (response.status >= 400) {
      findings.push({
        severity: "MEDIUM",
        category: "availability",
        title: `Resposta HTTP ${response.status}`,
        description: `A requisição para ${url} respondeu com status HTTP ${response.status}.`,
        suggestion: "Confirmar se a URL monitorada ainda é válida e acessível publicamente.",
      });
    }

    if (latencyMs > SLOW_LATENCY_MS) {
      findings.push({
        severity: "MEDIUM",
        category: "performance",
        title: "Tempo de resposta elevado",
        description: `O site respondeu em ${latencyMs}ms, acima do limite de ${SLOW_LATENCY_MS}ms.`,
        suggestion: "Investigar performance do servidor, banco de dados ou CDN.",
      });
    } else if (latencyMs > DEGRADED_LATENCY_MS) {
      findings.push({
        severity: "LOW",
        category: "performance",
        title: "Tempo de resposta acima do ideal",
        description: `O site respondeu em ${latencyMs}ms.`,
      });
    }

    return { reachable: true, statusCode: response.status, latencyMs, findings };
  } catch (error) {
    const latencyMs = Date.now() - startedAt;
    const message = error instanceof Error ? error.message : String(error);
    findings.push({
      severity: "CRITICAL",
      category: "availability",
      title: "Site inacessível",
      description: `Falha ao conectar em ${url}: ${message}`,
      suggestion: "Verificar se o servidor está no ar e se o DNS/SSL estão corretos.",
    });
    return { reachable: false, latencyMs, findings };
  } finally {
    clearTimeout(timeout);
  }
}
