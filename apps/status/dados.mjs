// Formato do dados.json. A gravação e a página usam a mesma conferência.

export const ESTADOS = ["no-ar", "atencao", "fora", "nao-conferido"];

const ID = /^[a-z0-9-]{1,40}$/;

export function vazio() {
  return { versao: 1, checagens: [], quedas: [] };
}

function exigir(condicao, motivo) {
  if (!condicao) throw new Error(`Dados inválidos: ${motivo}`);
}

const ehObjeto = (valor) => typeof valor === "object" && valor !== null && !Array.isArray(valor);

function ehHorario(valor) {
  if (typeof valor !== "string") return false;
  const data = new Date(valor);
  return !Number.isNaN(data.getTime()) && data.toISOString() === valor;
}

/** Devolve uma cópia só com os campos conhecidos. Qualquer coisa fora do formato vira erro. */
export function validarChecagem(checagem) {
  exigir(ehObjeto(checagem), "checagem não é objeto");
  const { site, quando, estado, ms, simulacao = false } = checagem;
  exigir(typeof site === "string" && ID.test(site), "site da checagem");
  exigir(ehHorario(quando), "horário da checagem");
  exigir(ESTADOS.includes(estado), "estado da checagem");
  exigir(ms === null || (Number.isInteger(ms) && ms >= 0 && ms <= 600_000), "tempo de resposta");
  exigir(typeof simulacao === "boolean", "marca de simulação da checagem");
  return { site, quando, estado, ms, ...(simulacao && { simulacao }) };
}

function validarQueda(queda) {
  exigir(ehObjeto(queda), "queda não é objeto");
  const { site, inicio, fim, simulacao } = queda;
  exigir(typeof site === "string" && ID.test(site), "site da queda");
  exigir(ehHorario(inicio), "início da queda");
  exigir(fim === null || (ehHorario(fim) && fim >= inicio), "fim da queda");
  exigir(typeof simulacao === "boolean", "marca de simulação da queda");
  return { site, inicio, fim, simulacao };
}

export function validar(dados) {
  exigir(ehObjeto(dados) && dados.versao === 1, "versão");
  exigir(Array.isArray(dados.checagens) && Array.isArray(dados.quedas), "listas");
  const checagens = dados.checagens.map(validarChecagem);
  const quedas = dados.quedas.map(validarQueda);
  const abertas = quedas.filter((queda) => queda.fim === null).map((queda) => queda.site);
  exigir(new Set(abertas).size === abertas.length, "duas quedas abertas no mesmo site");
  return { versao: 1, checagens, quedas };
}
