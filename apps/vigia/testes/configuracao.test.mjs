import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ANTERIORES, SITES } from "../../status/configuracao.mjs";

const ler = (nome) => readFileSync(new URL(`../../../${nome}`, import.meta.url), "utf8");
const pagina = ler("apps/status/index.html");

test("a lista de simular queda e a página falam dos sites vigiados, e só deles", () => {
  const [, opcoes] = ler(".github/workflows/vigia.yml").match(/^ {8}options: \[(.+)\]$/m);
  assert.deepEqual(opcoes.split(", "), ["nenhuma", ...SITES.map((site) => site.id)]);
  const [, descricao] = pagina.match(/<meta name="description" content="([^"]+)"/);
  for (const site of SITES) assert.ok(descricao.includes(site.nome), site.nome);
  for (const site of ANTERIORES) {
    assert.ok(!pagina.includes(site.nome), site.nome);
    assert.ok(!SITES.some(({ id }) => id === site.id), `${site.id} nos dois lugares`);
  }
  assert.ok(pagina.includes(`De olho em ${SITES.length} sites`));
});

test("toda parte que a página preenche existe no HTML", () => {
  const codigo = ler("apps/status/pagina.mjs");
  const partes = [...codigo.matchAll(/data-(?:parte|acao)="[a-z-]+"/g)].map(([parte]) => parte);
  assert.ok(partes.length >= 4);
  for (const parte of partes) assert.ok(pagina.includes(parte), parte);
});

test("o rodapé tem o aviso de privacidade, com contato e links, e o texto longo começa fechado", () => {
  const [rodape] = pagina.replace(/<!--[\s\S]*?-->/g, "").match(/<footer class="rodape">[\s\S]*<\/footer>/);
  const [inteiro] = rodape.match(/<details>\s*<summary>Ler o aviso de privacidade inteiro<\/summary>[\s\S]+<\/details>/) ?? [""];
  const aVista = rodape.replace(inteiro, "");
  for (const parte of [
    "Privacidade: esta página não usa cookies, não pede nada e não guarda dados de quem visita.",
    "Responsável: Chico Garcia, pessoa física.",
    "Contato: meltlabsgc@gmail.com.",
  ]) {
    assert.ok(aVista.includes(parte), `falta à vista no rodapé: ${parte}`);
  }
  for (const parte of [
    "endereço de internet (IP)",
    'href="https://vercel.com/legal/privacy-notice"',
    'href="https://docs.github.com/pt/site-policy/privacy-policies/github-general-privacy-statement"',
    "apagada em até 6 meses",
    "LGPD (art. 18)",
    'href="https://www.gov.br/anpd"',
  ]) {
    assert.ok(inteiro.includes(parte), `falta no aviso inteiro: ${parte}`);
  }
});

// Trava da publicação: endereço provisório ou com barra no fim não passa.
test("o endereço da Melt já é o de verdade (TROCAR em apps/status/configuracao.mjs)", () => {
  for (const { url } of SITES) assert.match(url, /^https:\/\/(?!.*\.invalid)[a-z0-9.-]+\.[a-z]+$/);
});
