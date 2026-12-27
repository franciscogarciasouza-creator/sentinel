import { connect } from "node:tls";
import type { Finding } from "../tipos.ts";

export interface SslCheckResult {
  valid: boolean;
  expiresAt?: Date;
  daysUntilExpiry?: number;
  findings: Finding[];
}

const EXPIRY_WARNING_DAYS = 14;
const CONNECT_TIMEOUT_MS = 8_000;

export function checkSsl(hostname: string): Promise<SslCheckResult> {
  return new Promise((resolvePromise) => {
    const socket = connect(
      { host: hostname, port: 443, servername: hostname, timeout: CONNECT_TIMEOUT_MS },
      () => {
        const cert = socket.getPeerCertificate();
        socket.end();

        if (!cert || !cert.valid_to) {
          resolvePromise({
            valid: false,
            findings: [
              {
                severity: "HIGH",
                category: "security",
                title: "Não foi possível obter o certificado SSL",
                description: `Conexão TLS estabelecida com ${hostname}, mas nenhum certificado foi retornado.`,
              },
            ],
          });
          return;
        }

        const expiresAt = new Date(cert.valid_to);
        const daysUntilExpiry = Math.floor((expiresAt.getTime() - Date.now()) / 86_400_000);
        const findings: Finding[] = [];

        if (daysUntilExpiry < 0) {
          findings.push({
            severity: "CRITICAL",
            category: "security",
            title: "Certificado SSL expirado",
            description: `O certificado SSL de ${hostname} expirou em ${expiresAt.toISOString()}.`,
            suggestion: "Renovar o certificado SSL imediatamente.",
          });
        } else if (daysUntilExpiry <= EXPIRY_WARNING_DAYS) {
          findings.push({
            severity: "HIGH",
            category: "security",
            title: "Certificado SSL próximo do vencimento",
            description: `O certificado SSL de ${hostname} expira em ${daysUntilExpiry} dia(s) (${expiresAt.toISOString()}).`,
            suggestion: "Renovar o certificado SSL antes do vencimento.",
          });
        }

        resolvePromise({ valid: daysUntilExpiry >= 0, expiresAt, daysUntilExpiry, findings });
      },
    );

    socket.on("error", (error) => {
      resolvePromise({
        valid: false,
        findings: [
          {
            severity: "HIGH",
            category: "security",
            title: "Falha na verificação SSL",
            description: `Erro ao conectar via TLS em ${hostname}:443 — ${error.message}`,
          },
        ],
      });
    });

    socket.on("timeout", () => {
      socket.destroy();
      resolvePromise({
        valid: false,
        findings: [
          {
            severity: "HIGH",
            category: "security",
            title: "Timeout na verificação SSL",
            description: `Conexão TLS com ${hostname}:443 excedeu ${CONNECT_TIMEOUT_MS}ms.`,
          },
        ],
      });
    });
  });
}
