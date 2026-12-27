// Visita os sites e diz o estado de cada um. Não grava histórico: isso é com o gravar.mjs.
import { appendFileSync } from "node:fs";
import { setTimeout as esperar } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { SITES } from "../status/configuracao.mjs";
import { healthEngine } from "../../packages/engines/health/src/index.ts";

const ESPERA_MS = 30_000;
// Endereço neutro, só para saber se a própria máquina do vigia está com internet.
const NEUTRO = "https://github.com";
const LIMITE_DO_NEUTRO_MS = 10_000;
const ESTADO = { passed: "no-ar", warning: "atencao", failed: "fora", error: "nao-conferido" };

// O site atendeu, mas devolveu página de erro (4xx ou 5xx).
const RESPOSTA_DE_ERRO = /^(Resposta HTTP 4|Servidor retornou erro 5)\d\d$/;

async function tentar(site, executar) {
  try {
    const resultado = await executar({ siteId: site.id, runId: "vigia", config: { url: site.url } });
    const titulos = (resultado.findings ?? []).map((achado) => achado.title);
    const comErro = titulos.some((titulo) => RESPOSTA_DE_ERRO.test(titulo));
    // Regra só do vigia: 4xx na página inicial é queda. O pacote devolve "warning" para os outros usos.
    const estado = comErro ? "fora" : (ESTADO[resultado.status] ?? "nao-conferido");
    const respondeu = comErro || estado === "no-ar" || estado === "atencao";
    return { estado, ms: respondeu ? Math.round(resultado.durationMs) : null, titulos };
  } catch {
    return { estado: "nao-conferido", ms: null, titulos: ["A checagem falhou do nosso lado"] };
  }
}

/** Só "fora" e "nao-conferido" pedem segunda tentativa, e vale o segundo resultado. */
async function checarSite(site, { executar, espera, registrar }) {
  let tentativa = await tentar(site, executar);
  registrar(`${site.nome}: ${tentativa.estado} ${tentativa.titulos.join("; ")}`.trim());
  if (tentativa.estado === "fora" || tentativa.estado === "nao-conferido") {
    await espera(ESPERA_MS);
    tentativa = await tentar(site, executar);
    registrar(`${site.nome}, segunda tentativa: ${tentativa.estado} ${tentativa.titulos.join("; ")}`.trim());
  }
  return { site: site.id, estado: tentativa.estado, ms: tentativa.ms, simulacao: false };
}

/** Qualquer resposta serve, até de erro: só importa se a internet da máquina funciona. */
async function temInternet() {
  try {
    await fetch(NEUTRO, { method: "HEAD", redirect: "manual", signal: AbortSignal.timeout(LIMITE_DO_NEUTRO_MS) });
    return true;
  } catch {
    return false;
  }
}

export async function checar({
  sites = SITES,
  simular = "",
  executar = healthEngine.run,
  espera = esperar,
  internet = temInternet,
  agora = () => new Date(),
  registrar = console.error,
} = {}) {
  const simulado = simular === "nenhuma" ? "" : simular;
  if (simulado && !sites.some((site) => site.id === simulado)) {
    throw new Error("Site inválido para simular queda.");
  }
  const resultados = await Promise.all(
    sites.map((site) => {
      if (site.id !== simulado) return checarSite(site, { executar, espera, registrar });
      registrar(`${site.nome}: queda simulada, o site não foi visitado`);
      return { site: site.id, estado: "fora", ms: null, simulacao: true };
    }),
  );
  // Se nenhum site visitado respondeu nada, o defeito pode ser daqui: sem internet, isso não é queda.
  const visitados = resultados.filter((item) => !item.simulacao);
  const semResposta = visitados.length > 0 && visitados.every((item) => item.estado === "fora" && item.ms === null);
  if (semResposta && !(await internet())) {
    registrar("O vigia está sem internet: nenhum site foi conferido");
    for (const item of visitados) item.estado = "nao-conferido";
  }
  return { quando: agora().toISOString(), resultados };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const linha = JSON.stringify(await checar({ simular: process.env.SIMULAR_QUEDA }));
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `resultado=${linha}\n`);
  console.log(linha);
}
