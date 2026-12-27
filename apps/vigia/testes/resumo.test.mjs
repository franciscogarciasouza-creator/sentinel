import assert from "node:assert/strict";
import { test } from "node:test";
import { SITES } from "../../status/configuracao.mjs";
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
const ver = (checagens, quedas = []) => resumir(validar({ versao: 1, checagens, quedas }), SITES, AGORA);
const dupla = (laflame, noxy, minutos) => [uma("laflame", laflame, minutos), uma("noxy-digital", noxy, minutos)];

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
    queda("laflame", 73),
  ]);
  assert.equal(geral.titulo, "LaFlame fora do ar");
  assert.equal(geral.frase, "Falhou em duas tentativas hoje às 14:17. Noxy Digital está no ar.");
  assert.deepEqual(quedas.map((item) => [item.estado, item.titulo, item.quando]), [
    ["aberta", "LaFlame: fora do ar agora", "Começou hoje, 13:17. Já dura cerca de 1 h."],
    ["resolvida", "Noxy Digital: queda resolvida", "Durou cerca de 2 h. De hoje, 09:30 a hoje, 11:30."],
  ]);
});

test("não conferido com queda aberta não afirma que o site segue fora", () => {
  const { geral, sites, quedas } = ver(dupla("nao-conferido", "no-ar"), [queda("laflame", 73)]);
  assert.match(geral.frase, /segue sem fim confirmado/);
  assert.equal(sites[0].resposta, "Sem medida");
  assert.equal(quedas[0].titulo, "LaFlame: queda sem fim confirmado");
});

test("simulação aparece marcada em todos os lugares", () => {
  const checagens = [uma("laflame", "fora", 13, { simulacao: true }), uma("noxy-digital", "no-ar")];
  const { geral, sites, quedas } = ver(checagens, [queda("laflame", 13, null, true)]);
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
  const { geral } = ver([uma("laflame", "no-ar", 400), uma("noxy-digital", "no-ar", 5)]);
  assert.equal(geral.estado, "parada");
});

test("aparelho com a hora atrasada não vê no ar", () => {
  const { geral, sites } = ver(dupla("no-ar", "no-ar", -300));
  assert.equal(geral.estado, "nao-conferido");
  assert.deepEqual(sites.map((site) => site.estado), ["nao-conferido", "nao-conferido"]);
});

test("disponibilidade ignora simulação e não conferido, e conta as checagens", () => {
  const checagens = [
    ...Array.from({ length: 1999 }, (_, n) => uma("laflame", n % 2 ? "no-ar" : "atencao", n + 1)),
    uma("laflame", "fora", 2000),
    uma("laflame", "fora", 2001, { simulacao: true }),
    uma("laflame", "nao-conferido", 2002),
  ];
  // 1999 de 2000 é 99,95%: arredonda para baixo, porque houve falha.
  assert.deepEqual(medirDisponibilidade(checagens), { disponibilidade: "99,9%", base: "2.000 checagens em 2 dias" });
});

test("sem checagem que conte, não mostra porcentagem", () => {
  const { disponibilidade } = medirDisponibilidade([uma("laflame", "nao-conferido")]);
  assert.doesNotMatch(disponibilidade, /%/);
});

test("horários por extenso", () => {
  assert.equal(dizerHorario(new Date(2026, 0, 14, 9, 5), AGORA), "ontem, 09:05");
  assert.equal(dizerHorario(new Date(2026, 0, 8, 9, 17), AGORA), "8 jan, 09:17");
  assert.equal(dizerHorario(new Date(2025, 11, 30, 9, 17), AGORA), "30 dez de 2025, 09:17");
});

test("texto malicioso no arquivo é recusado e site desconhecido não aparece", () => {
  assert.throws(() => ver([uma("<img src=x onerror=alert(1)>", "no-ar")]));
  assert.throws(() => ver([uma("laflame", "<script>")]));
  const { sites, quedas } = ver([...dupla("no-ar", "no-ar"), uma("intruso", "fora")], [queda("intruso", 10)]);
  assert.equal(sites.length, 2);
  assert.deepEqual(quedas, []);
});
