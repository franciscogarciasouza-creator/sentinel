import type { Engine, EngineInput, EngineResult, EngineStatus, Finding, Severity } from "./tipos.ts";
import { checkDns } from "./checks/dns.ts";
import { checkSsl } from "./checks/ssl.ts";
import { checkHttp } from "./checks/http.ts";

const SEVERITY_PENALTY: Record<Severity, number> = {
  CRITICAL: 40,
  HIGH: 20,
  MEDIUM: 10,
  LOW: 5,
  INFO: 0,
};

function scoreFromFindings(findings: Finding[]): number {
  const penalty = findings.reduce((total, finding) => total + SEVERITY_PENALTY[finding.severity], 0);
  return Math.max(0, 100 - penalty);
}

function statusFromFindings(findings: Finding[], reachable: boolean): EngineStatus {
  if (!reachable || findings.some((f) => f.severity === "CRITICAL")) return "failed";
  if (findings.some((f) => f.severity === "HIGH" || f.severity === "MEDIUM")) return "warning";
  return "passed";
}

async function run(input: EngineInput): Promise<EngineResult> {
  const startedAt = Date.now();

  try {
    const target = new URL(input.config.url);
    const findings: Finding[] = [];

    const [dnsResult, sslResult, httpResult] = await Promise.all([
      checkDns(target.hostname),
      target.protocol === "https:"
        ? checkSsl(target.hostname)
        : Promise.resolve({
            valid: false,
            findings: [
              {
                severity: "HIGH" as Severity,
                category: "security",
                title: "Site não utiliza HTTPS",
                description: `${input.config.url} está configurado para usar ${target.protocol.replace(":", "").toUpperCase()} em vez de HTTPS.`,
                suggestion: "Configurar HTTPS com um certificado SSL válido.",
              },
            ],
          }),
      checkHttp(target.toString()),
    ]);

    findings.push(...dnsResult.findings, ...sslResult.findings, ...httpResult.findings);

    return {
      engine: "health",
      status: statusFromFindings(findings, httpResult.reachable),
      score: scoreFromFindings(findings),
      findings,
      durationMs: Date.now() - startedAt,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      engine: "health",
      status: "error",
      findings: [
        {
          severity: "CRITICAL",
          category: "availability",
          title: "Erro interno na Health Engine",
          description: `Falha inesperada ao processar ${input.config.url}: ${message}`,
        },
      ],
      durationMs: Date.now() - startedAt,
    };
  }
}

export const healthEngine: Engine = { name: "health", run };
