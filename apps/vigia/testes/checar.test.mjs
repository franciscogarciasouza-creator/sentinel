import assert from "node:assert/strict";
import { test } from "node:test";
import { checar } from "../checar.mjs";

const SITES = [
  { id: "a", nome: "A", url: "https://a.invalid" },
  { id: "b", nome: "B", url: "https://b.invalid" },
];
const resposta = (status, ...titulos) => ({
  engine: "health",
  status,
  durationMs: 120,
  findings: titulos.map((title) => ({ title, severity: "MEDIUM", description: "SEGREDO bruto" })),
});

/** Cada site recebe uma fila de respostas; uma função na fila é chamada (serve para lançar erro). */
async function rodar(filas, opcoes = {}) {
  const visitas = [];
  const esperas = [];
  const registro = [];
  const saida = await checar({
    sites: SITES,
    executar: async ({ siteId }) => {
      visitas.push(siteId);
      const proxima = filas[siteId].shift();
      return typeof proxima === "function" ? proxima() : proxima;
    },
    espera: async (ms) => esperas.push(ms),
    internet: async () => true,
    agora: () => new Date("2026-01-15T17:17:00Z"),
    registrar: (linha) => registro.push(linha),
    ...opcoes,
  });
  return { ...saida, visitas, esperas, registro, estados: saida.resultados.map((item) => item.estado) };
}

test("traduz os estados e não repete quando está no ar ou com atenção", async () => {
  const saida = await rodar({ a: [resposta("passed")], b: [resposta("warning", "Tempo de resposta elevado")] });
  assert.deepEqual(saida.estados, ["no-ar", "atencao"]);
  assert.deepEqual(saida.esperas, []);
  assert.equal(saida.resultados[0].ms, 120);
});

test("a segunda tentativa, 30 segundos depois, salva de alarme falso", async () => {
  const saida = await rodar({ a: [resposta("failed"), resposta("passed")], b: [resposta("passed")] });
  assert.deepEqual(saida.estados, ["no-ar", "no-ar"]);
  assert.deepEqual(saida.esperas, [30_000]);
  assert.deepEqual(saida.visitas.sort(), ["a", "a", "b"]);
});

test("duas falhas seguidas contam como fora, sem tempo de resposta", async () => {
  const saida = await rodar({ a: [resposta("failed"), resposta("failed")], b: [resposta("passed")] });
  assert.deepEqual(saida.resultados[0], { site: "a", estado: "fora", ms: null, simulacao: false });
});

test("4xx e 5xx na página inicial contam como fora", async () => {
  const quatro = () => resposta("warning", "Resposta HTTP 404");
  const cinco = () => resposta("failed", "Servidor retornou erro 503");
  const saida = await rodar({ a: [quatro(), quatro()], b: [cinco(), cinco()] });
  assert.deepEqual(saida.estados, ["fora", "fora"]);
  assert.equal(saida.resultados[0].ms, 120);
});

test("erro da checagem vira não conferido e nada bruto sai no resultado nem no registro", async () => {
  const quebrar = () => {
    throw new Error("SEGREDO bruto");
  };
  const saida = await rodar({ a: [quebrar, quebrar], b: [resposta("error"), resposta("error")] });
  assert.deepEqual(saida.estados, ["nao-conferido", "nao-conferido"]);
  assert.doesNotMatch(JSON.stringify([saida.resultados, saida.registro]), /SEGREDO/);
});

test("vigia sem internet não acusa queda; com internet, os dois fora são queda", async () => {
  const mudos = () => ({ a: [resposta("failed"), resposta("failed")], b: [resposta("failed"), resposta("failed")] });
  assert.deepEqual((await rodar(mudos(), { internet: async () => false })).estados, ["nao-conferido", "nao-conferido"]);
  assert.deepEqual((await rodar(mudos(), { internet: async () => true })).estados, ["fora", "fora"]);
});

test("sem internet, a simulação continua valendo e só o site visitado vira não conferido", async () => {
  const saida = await rodar(
    { a: [], b: [resposta("failed"), resposta("failed")] },
    { simular: "a", internet: async () => false },
  );
  assert.deepEqual(saida.estados, ["fora", "nao-conferido"]);
});

test("se algum site respondeu, mesmo com erro, a internet do vigia não é posta em dúvida", async () => {
  const internet = async () => assert.fail("não devia testar a internet");
  const cinco = () => resposta("failed", "Servidor retornou erro 503");
  const comErro = { a: [resposta("failed"), resposta("failed")], b: [cinco(), cinco()] };
  assert.deepEqual((await rodar(comErro, { internet })).estados, ["fora", "fora"]);
  const umFora = { a: [resposta("failed"), resposta("failed")], b: [resposta("passed")] };
  assert.deepEqual((await rodar(umFora, { internet })).estados, ["fora", "no-ar"]);
});

test("a simulação marca o site escolhido sem visitá-lo", async () => {
  const saida = await rodar({ a: [], b: [resposta("passed")] }, { simular: "a" });
  assert.deepEqual(saida.resultados[0], { site: "a", estado: "fora", ms: null, simulacao: true });
  assert.deepEqual(saida.visitas, ["b"]);
});

test("simulação fora da lista é recusada; nenhuma e vazio não simulam", async () => {
  await assert.rejects(rodar({}, { simular: "a; rm -rf /" }), /inválido/);
  for (const simular of ["", "nenhuma", undefined]) {
    const saida = await rodar({ a: [resposta("passed")], b: [resposta("passed")] }, { simular });
    assert.deepEqual(saida.estados, ["no-ar", "no-ar"]);
  }
});
