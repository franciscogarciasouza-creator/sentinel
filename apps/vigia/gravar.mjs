// Junta o resultado da checagem ao dados.json. Não acessa a internet.
import { appendFileSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ANTERIORES, SITES } from "../status/configuracao.mjs";
import { validar, validarChecagem, vazio } from "../status/dados.mjs";

const DIA_MS = 86_400_000;
const GUARDAR_DIAS = 90;
const FOLGA_DO_RELOGIO_MS = 10 * 60_000;
const temSite = (lista, id) => lista.some((site) => site.id === id);

/** A entrada vem de outra tarefa: confere tudo e exige um resultado por site vigiado. */
export function lerResultado(texto, agora, sites = SITES) {
  let entrada;
  try {
    entrada = JSON.parse(texto);
  } catch {
    throw new Error("Resultado da checagem não é JSON.");
  }
  if (!Array.isArray(entrada?.resultados)) throw new Error("Resultado da checagem fora do formato.");
  const checagens = entrada.resultados.map((item) => validarChecagem({ ...item, quando: entrada.quando }));
  const recebidos = checagens.map((checagem) => checagem.site).sort();
  const esperados = sites.map((site) => site.id).sort();
  if (recebidos.join() !== esperados.join()) throw new Error("Resultado não traz exatamente os sites vigiados.");
  if (Date.parse(entrada.quando) > agora.getTime() + FOLGA_DO_RELOGIO_MS) {
    throw new Error("Resultado com horário no futuro.");
  }
  return checagens;
}

export function lerArquivo(caminho) {
  let texto;
  try {
    texto = readFileSync(caminho, "utf8");
  } catch (erro) {
    if (erro.code === "ENOENT") return vazio();
    throw erro;
  }
  try {
    return validar(JSON.parse(texto));
  } catch (erro) {
    throw new Error("O dados.json está corrompido. Nada foi gravado por cima.", { cause: erro });
  }
}

export function juntar(atual, novas, agora) {
  // Com horário no futuro guardado, toda checagem nova pareceria antiga e seria ignorada sem ninguém saber.
  const maximo = new Date(agora.getTime() + FOLGA_DO_RELOGIO_MS).toISOString();
  if (atual.checagens.some((checagem) => checagem.quando > maximo)) {
    throw new Error("O histórico tem checagem com horário no futuro. Nada foi gravado.");
  }

  const checagens = [...atual.checagens];
  const quedas = atual.quedas.map((queda) => ({ ...queda }));
  let quedaNova = false;

  for (const nova of novas) {
    // Repetir uma execução no GitHub traz o mesmo resultado: não conta de novo nem volta no tempo.
    if (checagens.some((antiga) => antiga.site === nova.site && antiga.quando >= nova.quando)) continue;
    checagens.push(nova);

    if (nova.estado === "nao-conferido") continue;
    const simulacao = nova.simulacao === true;
    const aberta = quedas.find((queda) => queda.site === nova.site && queda.fim === null);
    const quedaReal = nova.estado === "fora" && !simulacao;
    if (aberta && (nova.estado !== "fora" || (aberta.simulacao && quedaReal))) aberta.fim = nova.quando;
    if (nova.estado === "fora" && (!aberta || aberta.fim !== null)) {
      quedas.push({ site: nova.site, inicio: nova.quando, fim: null, simulacao });
      quedaNova = true;
    }
  }

  // O histórico de site que não é mais vigiado não cresce: fica inteiro.
  const limite = new Date(agora.getTime() - GUARDAR_DIAS * DIA_MS).toISOString();
  return {
    dados: {
      versao: 1,
      checagens: checagens.filter((checagem) => checagem.quando >= limite || temSite(ANTERIORES, checagem.site)),
      quedas: quedas.filter((queda) => queda.fim === null || queda.fim >= limite || temSite(ANTERIORES, queda.site)),
    },
    quedaNova,
  };
}

/** Uma linha por registro: cada gravação muda poucas linhas no histórico do git. */
export function escrever(caminho, dados) {
  const lista = (itens) => (itens.length ? `[\n${itens.map((item) => JSON.stringify(item)).join(",\n")}\n]` : "[]");
  const texto = `{"versao":1,"checagens":${lista(dados.checagens)},"quedas":${lista(dados.quedas)}}\n`;
  const provisorio = `${caminho}.novo`;
  writeFileSync(provisorio, texto);
  renameSync(provisorio, caminho);
}

export function gravar(caminho, resultado, agora = new Date()) {
  const novas = lerResultado(resultado, agora);
  const { dados, quedaNova } = juntar(lerArquivo(caminho), novas, agora);
  escrever(caminho, dados);
  return quedaNova;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const caminho = process.argv[2] ?? "dados.json";
  const quedaNova = gravar(caminho, process.env.RESULTADO);
  // Queda que ficou sem fim num site que não é mais vigiado não avisa ninguém: nada a fecharia.
  const quedaAberta = lerArquivo(caminho).quedas.some(
    (queda) => queda.fim === null && !queda.simulacao && temSite(SITES, queda.site),
  );
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `queda_nova=${quedaNova}\nqueda_aberta=${quedaAberta}\n`);
  }
  console.log(quedaNova ? "Gravado. Uma queda nova abriu." : "Gravado.");
}
