import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { validar, vazio } from "../../status/dados.mjs";
import { gravar, juntar, lerResultado } from "../gravar.mjs";

const pasta = mkdtempSync(join(tmpdir(), "vigia-"));
after(() => rmSync(pasta, { recursive: true, force: true }));

const HORA = 3_600_000;
const COMECO = Date.parse("2026-01-15T12:23:00Z");
const hora = (n) => new Date(COMECO + n * HORA);
const checagem = (n, estado, extra = {}) => ({
  site: "melt",
  quando: hora(n).toISOString(),
  estado,
  ms: estado === "no-ar" ? 200 : null,
  ...extra,
});

/** Roda uma sequência de horas e devolve os dados finais e em quais delas houve aviso. */
function sequencia(...checagens) {
  let dados = vazio();
  const avisos = [];
  checagens.forEach((item, n) => {
    const saida = juntar(dados, [item], hora(n));
    dados = validar(saida.dados);
    if (saida.quedaNova) avisos.push(n);
  });
  return { ...dados, avisos };
}
const simulada = { simulacao: true };

test("queda abre, continua uma só enquanto dura e fecha, com um aviso só", () => {
  const { quedas, avisos } = sequencia(
    checagem(0, "no-ar"),
    checagem(1, "fora"),
    checagem(2, "fora"),
    checagem(3, "fora"),
    checagem(4, "no-ar"),
  );
  assert.deepEqual(quedas, [
    { site: "melt", inicio: hora(1).toISOString(), fim: hora(4).toISOString(), simulacao: false },
  ]);
  assert.deepEqual(avisos, [1]);
});

test("erro da checagem não abre nem fecha queda", () => {
  assert.deepEqual(sequencia(checagem(0, "nao-conferido")).quedas, []);
  const { quedas, avisos } = sequencia(checagem(0, "fora"), checagem(1, "nao-conferido"), checagem(2, "fora"));
  assert.equal(quedas.length, 1);
  assert.equal(quedas[0].fim, null);
  assert.deepEqual(avisos, [0]);
});

test("com atenção fecha a queda, porque o site abre", () => {
  const { quedas } = sequencia(checagem(0, "fora"), checagem(1, "atencao"));
  assert.equal(quedas[0].fim, hora(1).toISOString());
});

test("queda simulada fica marcada, é uma só e fecha", () => {
  const { quedas, checagens, avisos } = sequencia(
    checagem(0, "fora", simulada),
    checagem(1, "fora", simulada),
    checagem(2, "no-ar"),
  );
  assert.equal(quedas.length, 1);
  assert.equal(quedas[0].simulacao, true);
  assert.equal(quedas[0].fim, hora(2).toISOString());
  assert.deepEqual(checagens.map((item) => item.simulacao === true), [true, true, false]);
  assert.deepEqual(avisos, [0]);
});

test("queda real no meio da simulada fecha a simulada, abre a real e avisa", () => {
  const { quedas, avisos } = sequencia(checagem(0, "fora", simulada), checagem(1, "fora"));
  assert.deepEqual(quedas.map((queda) => [queda.simulacao, queda.fim === null]), [[true, false], [false, true]]);
  assert.deepEqual(avisos, [0, 1]);
});

test("simular durante uma queda real não mexe nela", () => {
  const { quedas, avisos } = sequencia(checagem(0, "fora"), checagem(1, "fora", simulada));
  assert.deepEqual(quedas.map((queda) => [queda.simulacao, queda.fim]), [[false, null]]);
  assert.deepEqual(avisos, [0]);
});

test("repetir a mesma execução não conta de novo nem avisa de novo", () => {
  const primeira = juntar(vazio(), [checagem(0, "fora")], hora(0));
  const repetida = juntar(primeira.dados, [checagem(0, "fora")], hora(0));
  assert.deepEqual(repetida.dados, primeira.dados);
  assert.equal(repetida.quedaNova, false);
});

test("histórico com horário no futuro para com erro em vez de ignorar a checagem nova", () => {
  const caminho = join(pasta, "futuro.json");
  const texto = JSON.stringify({ ...vazio(), checagens: [checagem(5, "no-ar")] });
  writeFileSync(caminho, texto);
  assert.throws(() => gravar(caminho, JSON.stringify(resultado()), hora(0)), /futuro/);
  assert.equal(readFileSync(caminho, "utf8"), texto);
  rmSync(caminho);
});

test("limpa o que passou de 90 dias e nunca a queda aberta", () => {
  const dia = 24;
  const antigas = {
    versao: 1,
    checagens: [checagem(0, "no-ar"), checagem(2 * dia, "no-ar")],
    quedas: [
      { site: "melt", inicio: hora(0).toISOString(), fim: hora(1).toISOString(), simulacao: false },
      { site: "noxy-digital", inicio: hora(0).toISOString(), fim: null, simulacao: false },
    ],
  };
  const { dados } = juntar(antigas, [checagem(91 * dia, "no-ar")], hora(91 * dia));
  assert.deepEqual(dados.checagens.map((item) => item.quando), [hora(2 * dia), hora(91 * dia)].map((d) => d.toISOString()));
  assert.deepEqual(dados.quedas.map((queda) => queda.site), ["noxy-digital"]);
});

test("o histórico de site que deixou de ser vigiado fica inteiro, mesmo depois de 90 dias", () => {
  const laflame = { site: "laflame" };
  const antigo = {
    versao: 1,
    checagens: [checagem(0, "no-ar", laflame), checagem(1, "fora", laflame)],
    quedas: [
      { ...laflame, inicio: hora(-2).toISOString(), fim: hora(-1).toISOString(), simulacao: false },
      { ...laflame, inicio: hora(1).toISOString(), fim: null, simulacao: false },
    ],
  };
  const depois = 200 * 24;
  const { dados, quedaNova } = juntar(antigo, [checagem(depois, "no-ar")], hora(depois));
  assert.deepEqual(validar(dados), { versao: 1, checagens: [...antigo.checagens, checagem(depois, "no-ar")], quedas: antigo.quedas });
  assert.equal(quedaNova, false);
});

const resultado = (mudar = {}) => ({
  quando: hora(0).toISOString(),
  resultados: [
    { site: "melt", estado: "no-ar", ms: 200, simulacao: false },
    { site: "noxy-digital", estado: "fora", ms: null, simulacao: false },
  ],
  ...mudar,
});

test("arquivo inexistente é criado, sem sobra de arquivo provisório", () => {
  const caminho = join(pasta, "novo.json");
  assert.equal(gravar(caminho, JSON.stringify(resultado()), hora(0)), true);
  const dados = validar(JSON.parse(readFileSync(caminho, "utf8")));
  assert.equal(dados.checagens.length, 2);
  assert.equal(dados.quedas.length, 1);
  assert.deepEqual(readdirSync(pasta), ["novo.json"]);
});

test("arquivo corrompido para com erro e não é sobrescrito", () => {
  const corrompidos = [
    "",
    '{"versao":1,"checagens":[',
    "[]",
    '{"versao":2,"checagens":[],"quedas":[]}',
    '{"versao":1,"checagens":[{"site":"melt"}],"quedas":[]}',
    JSON.stringify({
      ...vazio(),
      quedas: [1, 2].map(() => ({ site: "melt", inicio: hora(0).toISOString(), fim: null, simulacao: false })),
    }),
  ];
  corrompidos.forEach((texto, n) => {
    const caminho = join(pasta, `corrompido-${n}.json`);
    writeFileSync(caminho, texto);
    assert.throws(() => gravar(caminho, JSON.stringify(resultado()), hora(0)), /corrompido/);
    assert.equal(readFileSync(caminho, "utf8"), texto);
  });
});

test("entrada inválida é recusada antes de tocar no arquivo", () => {
  const [melt, noxy] = resultado().resultados;
  const invalidas = [
    undefined,
    "",
    "não é json",
    "null",
    "[]",
    JSON.stringify(resultado({ quando: "ontem" })),
    JSON.stringify(resultado({ quando: hora(5).toISOString() })),
    JSON.stringify(resultado({ resultados: [melt] })),
    JSON.stringify(resultado({ resultados: [melt, melt] })),
    JSON.stringify(resultado({ resultados: [melt, noxy, { ...noxy, site: "intruso" }] })),
    JSON.stringify(resultado({ resultados: [melt, { ...noxy, estado: "<b>oi</b>" }] })),
    JSON.stringify(resultado({ resultados: [melt, { ...noxy, ms: -1 }] })),
    JSON.stringify(resultado({ resultados: [melt, { ...noxy, simulacao: "sim" }] })),
  ];
  const caminho = join(pasta, "intocado.json");
  for (const texto of invalidas) assert.throws(() => gravar(caminho, texto, hora(0)));
  assert.equal(readdirSync(pasta).includes("intocado.json"), false);
});

test("campo desconhecido não chega ao histórico", () => {
  const entrada = resultado();
  entrada.resultados[0].mensagem = "erro bruto";
  assert.doesNotMatch(JSON.stringify(lerResultado(JSON.stringify(entrada), hora(0))), /bruto/);
});
