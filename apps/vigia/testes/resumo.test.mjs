import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { ANTERIORES, SITES } from "../../status/configuracao.mjs";
import { validar } from "../../status/dados.mjs";
import { dizerHorario, medirDisponibilidade, resumir } from "../../status/resumo.mjs";

const MINUTO = 60_000;
const AGORA = new Date(2026, 0, 15, 14, 30); // no fuso do computador que testa
const ha = (minutos) => new Date(AGORA - minutos * MINUTO).toISOString();
const uma = (site, estado, minutos = 13, extra = {}) => ({
  site,
  quando: ha(minutos),
  estado,
  ms: estado === "no-ar" || estado === "atencao" ? 412 : null,
  ...extra,
});
const queda = (site, inicio, fim = null, simulacao = false) => ({
  site,
  inicio: ha(inicio),
  fim: fim === null ? null : ha(fim),
  simulacao,
});
const ver = (checagens, quedas = []) => resumir(validar({ versao: 1, checagens, quedas }), SITES, AGORA, ANTERIORES);
const dupla = (melt, noxy, minutos) => [uma("melt", melt, minutos), uma("noxy-digital", noxy, minutos)];

test("sem dados ainda: sem porcentagem e sem cartões", () => {
  const { geral, sites } = ver([]);
  assert.equal(geral.estado, "sem-dados");
  assert.deepEqual(sites, []);
});

test("tudo no ar", () => {
  const { geral, sites } = ver(dupla("no-ar", "no-ar"));
  assert.deepEqual(geral, {
    estado: "no-ar",
    titulo: "Tudo no ar",
    frase: "Os 2 sites responderam na última checagem, hoje às 14:17.",
  });
  assert.equal(sites[0].resposta, "412 ms");
  assert.equal(sites[0].checagem, "hoje, 14:17");
});

test("quem manda no estado geral: fora, atenção, não conferido, no ar", () => {
  const casos = [
    ["fora", "atencao", "fora"],
    ["atencao", "nao-conferido", "atencao"],
    ["nao-conferido", "no-ar", "nao-conferido"],
  ];
  for (const [a, b, esperado] of casos) assert.equal(ver(dupla(a, b)).geral.estado, esperado);
});

test("fora do ar, com a queda aberta primeiro na lista", () => {
  const { geral, quedas } = ver(dupla("fora", "no-ar"), [
    queda("noxy-digital", 300, 180),
    queda("melt", 73),
  ]);
  assert.equal(geral.titulo, "Melt fora do ar");
  assert.equal(geral.frase, "Falhou em duas tentativas hoje às 14:17. Noxy Digital está no ar.");
  assert.deepEqual(quedas.map((item) => [item.estado, item.titulo, item.quando]), [
    ["aberta", "Melt: fora do ar agora", "Começou hoje, 13:17. Já dura cerca de 1 h."],
    ["resolvida", "Noxy Digital: queda resolvida", "Durou cerca de 2 h. De hoje, 09:30 a hoje, 11:30."],
  ]);
});

test("não conferido com queda aberta não afirma que o site segue fora", () => {
  const { geral, sites, quedas } = ver(dupla("nao-conferido", "no-ar"), [queda("melt", 73)]);
  assert.match(geral.frase, /segue sem fim confirmado/);
  assert.equal(sites[0].resposta, "Sem medida");
  assert.equal(quedas[0].titulo, "Melt: queda sem fim confirmado");
});

test("simulação aparece marcada em todos os lugares", () => {
  const checagens = [uma("melt", "fora", 13, { simulacao: true }), uma("noxy-digital", "no-ar")];
  const { geral, sites, quedas } = ver(checagens, [queda("melt", 13, null, true)]);
  assert.equal(geral.simulacao, true);
  assert.equal(geral.titulo, "Testando uma queda");
  assert.equal(sites[0].rotulo, "Fora do ar (simulação)");
  assert.equal(quedas[0].simulacao, true);
});

test("checagem parada só depois de 3 horas, e aí nenhum site aparece no ar", () => {
  assert.equal(ver(dupla("no-ar", "no-ar", 180)).geral.estado, "no-ar");
  const { geral, sites } = ver(dupla("no-ar", "fora", 373));
  assert.equal(geral.titulo, "Checagem parada");
  assert.match(geral.frase, /^A última foi hoje às 08:17, há 6 horas\./);
  assert.deepEqual(sites.map((site) => site.estado), ["parada", "parada"]);
  assert.deepEqual(sites.map((site) => site.resposta), ["Sem medida", "Sem medida"]);
});

test("se um só site ficou para trás, a página também acusa a parada", () => {
  const { geral } = ver([uma("melt", "no-ar", 400), uma("noxy-digital", "no-ar", 5)]);
  assert.equal(geral.estado, "parada");
});

test("aparelho com a hora atrasada não vê no ar", () => {
  const { geral, sites } = ver(dupla("no-ar", "no-ar", -300));
  assert.equal(geral.estado, "nao-conferido");
  assert.deepEqual(sites.map((site) => site.estado), ["nao-conferido", "nao-conferido"]);
});

test("disponibilidade ignora simulação e não conferido, e conta as checagens", () => {
  const checagens = [
    ...Array.from({ length: 1999 }, (_, n) => uma("melt", n % 2 ? "no-ar" : "atencao", n + 1)),
    uma("melt", "fora", 2000),
    uma("melt", "fora", 2001, { simulacao: true }),
    uma("melt", "nao-conferido", 2002),
  ];
  // 1999 de 2000 é 99,95%: arredonda para baixo, porque houve falha.
  assert.deepEqual(medirDisponibilidade(checagens), { disponibilidade: "99,9%", base: "2.000 checagens em 2 dias" });
});

test("sem checagem que conte, não mostra porcentagem", () => {
  const { disponibilidade } = medirDisponibilidade([uma("melt", "nao-conferido")]);
  assert.doesNotMatch(disponibilidade, /%/);
});

test("site que deixou de ser vigiado aparece à parte e não muda nada nos de agora", () => {
  const deAgora = dupla("no-ar", "no-ar");
  const antigas = [uma("laflame", "fora", 5000), ...Array.from({ length: 9 }, (_, n) => uma("laflame", "no-ar", 4000 - n))];
  const antes = ver(deAgora);
  const { anteriores, quedas, ...resto } = ver([...antigas, ...deAgora], [queda("laflame", 5000, 4000)]);
  assert.deepEqual(resto, { geral: antes.geral, sites: antes.sites });
  assert.deepEqual(resto.sites.map((site) => site.nome), ["Melt", "Noxy Digital"]);
  assert.equal(resto.sites[0].base, "1 checagem em 1 dia");
  assert.deepEqual(anteriores, [
    "LaFlame: vigia encerrada. A última checagem foi 12 jan às 19:58. " +
      "Disponibilidade até lá: 90% (10 checagens em 1 dia), fora da conta dos sites de agora.",
  ]);
  assert.deepEqual(quedas.map((item) => [item.estado, item.titulo]), [["resolvida", "LaFlame: queda resolvida"]]);
  assert.deepEqual(antes.anteriores, [], "sem histórico, sem linha");
});

// Faz as vezes do navegador: cada peça da página só guarda o que pagina.mjs escreve nela.
class Peca {
  dataset = {};
  textContent = "";
  children = [];
  #partes = new Map();
  querySelector(seletor) {
    if (!this.#partes.has(seletor)) this.#partes.set(seletor, new Peca());
    return this.#partes.get(seletor);
  }
  get content() {
    return { firstElementChild: { cloneNode: () => new Peca() } };
  }
  append(peca) {
    this.children.push(peca);
  }
  setAttribute() {}
  addEventListener() {}
}

test("a página escreve na tela que a vigia da LaFlame foi encerrada", async (t) => {
  t.after(() => ["document", "window"].forEach((nome) => delete globalThis[nome]));
  Object.assign(globalThis, { document: new Peca(), window: new Peca() });
  t.mock.method(globalThis, "setInterval", () => {});
  const checagens = [uma("laflame", "no-ar", 4000), ...dupla("no-ar", "no-ar")];
  t.mock.method(globalThis, "fetch", async () => Response.json({ versao: 1, checagens, quedas: [] }));
  await import("../../status/pagina.mjs");
  await setImmediate();
  const linha = document.querySelector('[data-parte="anteriores"]');
  assert.match(linha.textContent, /^LaFlame: vigia encerrada\./);
  assert.equal(linha.hidden, false);
});

test("queda sem fim de site que deixou de ser vigiado não vira queda de agora", () => {
  const { geral, quedas } = ver([uma("laflame", "fora", 100), ...dupla("no-ar", "no-ar")], [
    queda("laflame", 100),
    queda("noxy-digital", 90, 60),
  ]);
  assert.equal(geral.titulo, "Tudo no ar");
  assert.deepEqual(quedas.map((item) => [item.estado, item.titulo]), [
    ["resolvida", "Noxy Digital: queda resolvida"],
    ["nao-conferido", "LaFlame: queda sem fim confirmado"],
  ]);
  assert.match(quedas[1].quando, /^Começou hoje, 12:50\. O site deixou de ser vigiado antes/);
});

test("site novo, ainda sem visita, não aparece como erro nem como no ar", () => {
  const { geral, sites } = ver([uma("laflame", "no-ar"), uma("noxy-digital", "no-ar")]);
  assert.deepEqual(geral, {
    estado: "sem-dados",
    titulo: "Melt: ainda sem checagem",
    frase: "A primeira visita pode demorar algumas horas. Noxy Digital está no ar.",
  });
  const { rotulo, resposta, checagem, disponibilidade } = sites[0];
  assert.deepEqual([rotulo, resposta, checagem, disponibilidade], ["Ainda sem checagem", "Sem medida", "Nenhuma", "Sem medida"]);
  for (const [estado, titulo] of [["fora", "Noxy Digital fora do ar"], ["atencao", "No ar, com atenção"], ["nao-conferido", "Noxy Digital: não conferido"]]) {
    const outro = ver([uma("noxy-digital", estado)]).geral;
    assert.equal(outro.titulo, titulo);
    assert.match(outro.frase, /Melt: ainda sem checagem\.$/);
  }
});

test("horários por extenso", () => {
  assert.equal(dizerHorario(new Date(2026, 0, 14, 9, 5), AGORA), "ontem, 09:05");
  assert.equal(dizerHorario(new Date(2026, 0, 8, 9, 17), AGORA), "8 jan, 09:17");
  assert.equal(dizerHorario(new Date(2025, 11, 30, 9, 17), AGORA), "30 dez de 2025, 09:17");
});

test("texto malicioso no arquivo é recusado e site desconhecido não aparece", () => {
  assert.throws(() => ver([uma("<img src=x onerror=alert(1)>", "no-ar")]));
  assert.throws(() => ver([uma("melt", "<script>")]));
  const { sites, quedas } = ver([...dupla("no-ar", "no-ar"), uma("intruso", "fora")], [queda("intruso", 10)]);
  assert.equal(sites.length, 2);
  assert.deepEqual(quedas, []);
});
