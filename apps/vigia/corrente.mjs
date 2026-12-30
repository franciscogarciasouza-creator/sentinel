// A corrente de visitas: cada visita marca a próxima, porque o agendamento do GitHub atrasa horas.
//   node apps/vigia/corrente.mjs conferir dados.json   |   node apps/vigia/corrente.mjs marcar
import { appendFileSync } from "node:fs";
import { setTimeout as esperar } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { lerArquivo } from "./gravar.mjs";

const MINUTO = 60_000;
// Os dois freios. Mudar a espera no GitHub para menos que isso para a corrente em vez de acelerar.
export const MINIMO_ENTRE_VISITAS_MS = 50 * MINUTO;
const TENTATIVAS = 3;
const PAUSA_MS = 20_000;

/**
 * Diz se a visita marcada deve acontecer. Quem não visita também não marca a próxima.
 * Freio 1: sem os 120 minutos de espera, para com erro. É o que impede visita sem fim.
 * Freio 2: se outra visita acabou de acontecer, sai de cena. É o que impede a corrente de se multiplicar: cabem no máximo duas.
 */
export function ehAVez({ marcadaEm, dados, agora }) {
  const esperou = agora - Date.parse(marcadaEm);
  if (!(esperou >= MINIMO_ENTRE_VISITAS_MS)) {
    throw new Error('A espera não aconteceu. Confira os 120 minutos do ambiente "espera-da-visita" no GitHub.');
  }
  const ultima = Math.max(...dados.checagens.map((checagem) => Date.parse(checagem.quando)));
  return agora - ultima >= MINIMO_ENTRE_VISITAS_MS;
}

/** Pede ao GitHub uma execução nova. Ela nasce parada na espera do ambiente, sem máquina ligada. */
export async function marcar({ servidor, repositorio, chave, agora = new Date(), pausa = esperar }) {
  for (let tentativa = 1; ; tentativa++) {
    const resposta = await fetch(`${servidor}/repos/${repositorio}/actions/workflows/vigia.yml/dispatches`, {
      method: "POST",
      headers: { accept: "application/vnd.github+json", authorization: `Bearer ${chave}` },
      body: JSON.stringify({ ref: "main", inputs: { marcada_em: agora.toISOString() } }),
      signal: AbortSignal.timeout(PAUSA_MS),
    }).catch(() => null);
    if (resposta?.ok) return;
    if (tentativa === TENTATIVAS) throw new Error(`O GitHub não marcou a próxima visita (${resposta?.status ?? "sem resposta"}).`);
    await pausa(PAUSA_MS);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { MARCADA_EM, CHAVE, GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_OUTPUT } = process.env;
  if (process.argv[2] === "conferir") {
    const vez = ehAVez({ marcadaEm: MARCADA_EM, dados: lerArquivo(process.argv[3]), agora: new Date() });
    if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `vez=${vez ? "sim" : "nao"}\n`);
    console.log(vez ? "É a vez desta visita." : "Outra visita acabou de acontecer. Esta termina aqui.");
  } else if (process.argv[2] === "marcar") {
    await marcar({ servidor: GITHUB_API_URL, repositorio: GITHUB_REPOSITORY, chave: CHAVE });
    console.log("Próxima visita marcada.");
  } else {
    throw new Error("Use: corrente.mjs conferir dados.json | marcar");
  }
}
