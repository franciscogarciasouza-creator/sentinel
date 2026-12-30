// A corrente de visitas. As condições vêm do próprio vigia.yml e rodam num GitHub de mentira, com relógio próprio,
// que imita só as regras escritas na documentação. Não prova o GitHub de verdade: isso só depois de publicar.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { PARADA_MS } from "../../status/resumo.mjs";
import { ehAVez, marcar, MINIMO_ENTRE_VISITAS_MS } from "../corrente.mjs";

const RAIZ = fileURLToPath(new URL("../../../", import.meta.url));
const ler = (nome) => readFileSync(join(RAIZ, nome), "utf8").replaceAll("\r\n", "\n");
const VIGIA = ler(".github/workflows/vigia.yml");
const MINUTO = 60_000;
const HORA = 60 * MINUTO;
const ESPERA = 120;

const pasta = mkdtempSync(join(tmpdir(), "vigia-corrente-"));
after(() => rmSync(pasta, { recursive: true, force: true }));

const semChaves = (texto) => texto?.replace(/^\$\{\{ (.+) \}\}$/, "$1");
const TAREFAS = Object.fromEntries(
  [...VIGIA.split("\njobs:\n")[1].matchAll(/^ {2}(\w+):\n((?: {4}.*\n?|\n| {2}#.*\n)*)/gm)].map(([, nome, texto]) => {
    const campo = (chave) => semChaves(texto.match(new RegExp(`^ {4}${chave}: (.+)$`, "m"))?.[1]);
    return [nome, { texto, precisa: campo("needs"), se: campo("if") }];
  }),
);

/** Conta uma condição do arquivo. Sem função de situação, o GitHub exige sucesso em toda a fila de trás. */
function vale(condicao = "success()", { needs = {}, github = {}, inputs = {}, steps = {}, atras = [] }) {
  const inteira = /\b(always|cancelled|failure|success)\(/.test(condicao) ? condicao : `success() && (${condicao})`;
  const funcoes = [() => atras.every((resultado) => resultado === "success"), () => false];
  const nomes = ["needs", "github", "inputs", "steps", "success", "cancelled"];
  return Boolean(new Function(...nomes, `return ${inteira}`)(needs, github, inputs, steps, ...funcoes));
}

/**
 * Roda a automação num relógio de mentira, em minutos. "agendadas" são as horas em que o GitHub entregou o agendamento.
 * Devolve as contas do período: visitas, gravações, execuções e quantas esperavam ao mesmo tempo e no fim.
 */
function simular({ horas = 24, agendadas = [], espera = ESPERA, cancela, gravacaoFalha = false, naoMarca = () => false }) {
  const { texto } = TAREFAS.esperar;
  const comEspera = /^ {6}name: espera-da-visita$/m.test(texto) ? espera : 0;
  const cancelaAnterior = cancela ?? /^ {6}group: espera\n {6}cancel-in-progress: true$/m.test(texto);
  const dados = { checagens: [] };
  const visitas = [];
  const fila = [{ minuto: 0, evento: "workflow_dispatch" }, ...agendadas.map((hora) => ({ minuto: hora * 60, evento: "schedule" }))];
  let execucoes = 0;
  let gravadas = 0;
  let esperando = [];
  let maisEsperando = 0;

  /** O que vem depois da espera, na mesma execução. */
  const continuar = (minuto, github, inputs, esperar) => {
    const roda = (nome, needs, atras) => vale(TAREFAS[nome].se, { needs, github, inputs, atras });
    const depois = { esperar };
    if (roda("marcar", depois, [esperar.result]) && !naoMarca(minuto)) {
      fila.push({ minuto: minuto + 0.5, evento: "workflow_dispatch", marcadaEm: new Date((minuto + 0.5) * MINUTO).toISOString() });
    }
    if (!roda("checar", depois, [esperar.result])) return;
    visitas.push(minuto + 1);
    if (gravacaoFalha || !roda("gravar", { checar: { result: "success" } }, [esperar.result, "success"])) return;
    gravadas++;
    fila.push({ minuto: minuto + 1.5, gravar: new Date((minuto + 1) * MINUTO).toISOString() });
  };

  while (fila.length) {
    fila.sort((a, b) => a.minuto - b.minuto);
    const { minuto, evento, marcadaEm, gravar, acordar } = fila.shift();
    if (minuto > horas * 60 || execucoes > 500) break;
    if (gravar) {
      dados.checagens.push({ quando: gravar });
    } else if (acordar) {
      if (!esperando.includes(acordar)) continue;
      esperando = esperando.filter((outra) => outra !== acordar);
      let esperar;
      try {
        const vez = ehAVez({ marcadaEm: acordar.marcadaEm, dados, agora: new Date(minuto * MINUTO) });
        esperar = { result: "success", outputs: { vez: vez ? "sim" : "nao" } };
      } catch {
        esperar = { result: "failure", outputs: {} };
      }
      continuar(minuto, acordar.github, acordar.inputs, esperar);
    } else {
      execucoes++;
      const github = { event_name: evento };
      const inputs = marcadaEm ? { marcada_em: marcadaEm } : {};
      if (!vale(TAREFAS.esperar.se, { github, inputs })) {
        continuar(minuto, github, inputs, { result: "skipped", outputs: {} });
        continue;
      }
      if (cancelaAnterior) {
        for (const outra of esperando.splice(0)) continuar(minuto, outra.github, outra.inputs, { result: "cancelled", outputs: {} });
      }
      const execucao = { marcadaEm, github, inputs };
      esperando.push(execucao);
      maisEsperando = Math.max(maisEsperando, esperando.length);
      fila.push({ minuto: minuto + comEspera, acordar: execucao });
    }
  }
  const pausas = visitas.slice(1).map((visita, posicao) => visita - visitas[posicao]);
  const maiorPausa = Math.max(...pausas, horas * 60 - visitas.at(-1));
  return { visitas: visitas.length, gravadas, maiorPausa, execucoes, maisEsperando, esperando: esperando.length };
}

// Pausas de 5 a 11 horas, como as medidas em 27 a 29/12/2026.
const ATRASADO = [5.2, 13.7, 24.4, 31.1, 42.3];

test("sozinha, a corrente faz uma visita a cada 2 horas", () => {
  const { visitas, maiorPausa, esperando } = simular({});
  assert.ok(visitas >= 11 && visitas <= 12, `${visitas} visitas em 24 horas`);
  assert.ok(maiorPausa <= 122, `${maiorPausa} minutos sem visita`);
  assert.equal(esperando, 1);
});

test("com o agendamento atrasado no meio, segue uma corrente só e nenhuma pausa passa de 2 horas e pouco", () => {
  const { visitas, gravadas, maiorPausa, maisEsperando, esperando } = simular({ horas: 48, agendadas: ATRASADO });
  assert.ok(visitas >= 23 && visitas <= 24 + ATRASADO.length, `${visitas} visitas em 48 horas`);
  assert.ok(maiorPausa <= 122, `${maiorPausa} minutos sem visita`);
  assert.equal(gravadas, visitas, "toda visita é gravada");
  assert.deepEqual({ maisEsperando, esperando }, { maisEsperando: 1, esperando: 1 });
});

test("se o GitHub não trocar a espera antiga pela nova, sobram no máximo duas correntes: uma visita por hora", () => {
  const { visitas, esperando } = simular({ horas: 48, agendadas: ATRASADO, cancela: false });
  assert.ok(visitas <= 48 + ATRASADO.length, `${visitas} visitas em 48 horas`);
  assert.ok(esperando <= 2, `${esperando} correntes`);
});

test("sem a espera do ambiente, para na primeira em vez de disparar sem fim, mesmo sem conseguir gravar", () => {
  for (const gravacaoFalha of [false, true]) {
    const { visitas, execucoes } = simular({ espera: 0, gravacaoFalha });
    assert.deepEqual({ visitas, execucoes }, { visitas: 1, execucoes: 2 });
  }
});

test("gravação que falha não para a corrente", () => {
  assert.ok(simular({ gravacaoFalha: true }).visitas >= 11);
});

test("corrente quebrada volta na visita seguinte do agendamento", () => {
  const { visitas, maiorPausa } = simular({ agendadas: [9], naoMarca: (minuto) => minuto > 200 && minuto < 260 });
  assert.ok(maiorPausa > 4 * 60 && maiorPausa < 6 * 60, `${maiorPausa} minutos parada`);
  assert.ok(visitas >= 10, `${visitas} visitas`);
});

test("os dois freios valem a partir de 50 minutos", () => {
  const agora = new Date("2026-12-29T12:00:00.000Z");
  const ha = (minutos) => new Date(agora - minutos * MINUTO).toISOString();
  const vez = (espera, ...visitas) => ehAVez({ marcadaEm: ha(espera), dados: { checagens: visitas.map((m) => ({ quando: ha(m) })) }, agora });
  assert.equal(MINIMO_ENTRE_VISITAS_MS, 50 * MINUTO);
  assert.equal(vez(120, 121), true);
  assert.equal(vez(50, 50), true);
  assert.equal(vez(120, 49), false);
  assert.equal(vez(120, 49, 300), false, "vale a visita mais nova, em qualquer ordem");
  assert.equal(vez(120), true, "sem histórico ainda");
  for (const cedo of [49, 0, -5]) assert.throws(() => vez(cedo, 121), /A espera não aconteceu/);
  for (const marcadaEm of ["", undefined, "ontem"]) {
    assert.throws(() => ehAVez({ marcadaEm, dados: { checagens: [] }, agora }), /A espera não aconteceu/);
  }
});

/** Roda o passo como está no arquivo, só com as variáveis que ele recebe. Não trava o servidor de mentira. */
function rodarPasso(tarefa, comando, valores, fora = {}) {
  const passo = TAREFAS[tarefa].texto.split("\n      - ").find((texto) => texto.includes(`run: node ${comando}`));
  const saida = join(pasta, `saida-${Math.random()}`);
  writeFileSync(saida, "");
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, GITHUB_OUTPUT: saida, ...fora };
  for (const [, nome, valor] of passo.matchAll(/^ {10}([A-Z_]+): (.+)$/gm)) env[nome] = valores[semChaves(valor)] ?? "";
  const [, argumentos] = passo.match(/^ {8}run: node (.+)$/m);
  const [programa, ...resto] = argumentos.split(" ");
  return new Promise((pronto) => {
    execFile(process.execPath, [join(RAIZ, programa), ...resto], { cwd: pasta, env }, (erro, stdout, stderr) => {
      const [, id] = passo.match(/^ {8}id: (.+)$/m) ?? [];
      const outputs = Object.fromEntries(readFileSync(saida, "utf8").trim().split("\n").map((linha) => linha.split("=")));
      pronto({ codigo: erro?.code ?? 0, tudo: stdout + stderr, steps: { [id]: { outputs } } });
    });
  });
}

test("a resposta do passo que confere chega às outras tarefas", async () => {
  const ha = (minutos) => new Date(Date.now() - minutos * MINUTO).toISOString();
  const [, saida] = TAREFAS.esperar.texto.match(/^ {6}vez: \$\{\{ (.+) \}\}$/m);
  const conferir = async (espera, ultima) => {
    const checagens = [{ site: "melt", quando: ha(ultima), estado: "no-ar", ms: 100 }];
    writeFileSync(join(pasta, "dados.json"), JSON.stringify({ versao: 1, checagens, quedas: [] }));
    const { codigo, steps } = await rodarPasso("esperar", "apps/vigia/corrente.mjs", { "inputs.marcada_em": ha(espera) });
    const vez = new Function("steps", `return ${saida}`)(steps);
    const esperar = { result: codigo === 0 ? "success" : "failure", outputs: { vez } };
    return ["marcar", "checar"].map((nome) => vale(TAREFAS[nome].se, { needs: { esperar }, atras: [esperar.result] }));
  };
  assert.deepEqual(await conferir(120, 121), [true, true]);
  assert.deepEqual(await conferir(120, 10), [false, false]);
  assert.deepEqual(await conferir(1, 121), [false, false]);
});

test("marcar faz um pedido só ao GitHub, com a chave no cabeçalho e o horário na entrada certa", async (t) => {
  const pedidos = [];
  const respostas = [];
  const servidor = createServer(async (pedido, resposta) => {
    let corpo = "";
    for await (const parte of pedido) corpo += parte;
    pedidos.push({ metodo: pedido.method, caminho: pedido.url, chave: pedido.headers.authorization, corpo });
    resposta.writeHead(respostas.shift() ?? 204).end();
  });
  await new Promise((pronto) => servidor.listen(0, "127.0.0.1", pronto));
  t.after(() => servidor.close());
  const endereco = `http://127.0.0.1:${servidor.address().port}`;

  const saida = await rodarPasso("marcar", "apps/vigia/corrente.mjs", { "github.token": "chave-de-teste" }, {
    GITHUB_API_URL: endereco,
    GITHUB_REPOSITORY: "dono/projeto",
  });
  assert.equal(saida.codigo, 0, saida.tudo);
  assert.doesNotMatch(saida.tudo, /chave-de-teste/);
  assert.equal(pedidos.length, 1);
  const [{ metodo, caminho, chave, corpo }] = pedidos.splice(0);
  assert.deepEqual([metodo, caminho], ["POST", "/repos/dono/projeto/actions/workflows/vigia.yml/dispatches"]);
  assert.equal(chave, "Bearer chave-de-teste");
  const { ref, inputs } = JSON.parse(corpo);
  assert.equal(ref, "main");
  assert.deepEqual(Object.keys(inputs), ["marcada_em"]);
  assert.ok(Math.abs(Date.now() - Date.parse(inputs.marcada_em)) < MINUTO);
  assert.match(VIGIA, /^ {6}marcada_em:\n/m, "a entrada existe no arquivo");

  // Tropeço do GitHub: tenta de novo com pausa. Na terceira recusa, para com erro.
  const pausas = [];
  const pedir = () => marcar({ servidor: endereco, repositorio: "dono/projeto", chave: "x", pausa: async (ms) => pausas.push(ms) });
  respostas.push(502);
  await pedir();
  assert.deepEqual([pedidos.splice(0).length, pausas.splice(0)], [2, [20_000]]);
  respostas.push(403, 403, 403);
  await assert.rejects(pedir(), /não marcou a próxima visita \(403\)/);
  assert.equal(pedidos.length, 3);
});

test("a visita do agendamento avisa a queda que já estava aberta; a do robô só a que abriu nela", async () => {
  const quando = (minutos) => new Date(Date.now() - minutos * MINUTO).toISOString();
  const avisos = [...TAREFAS.gravar.texto.matchAll(/^ {8}if: (.+)\n {8}run: .+ && exit 1$/gm)].map(([, condicao]) => condicao);
  const visita = async (minutos, estado, simulacao = false) => {
    const resultados = ["melt", "noxy-digital"].map((site, n) => ({ site, estado: n ? "no-ar" : estado, ms: null, simulacao: !n && simulacao }));
    const RESULTADO = JSON.stringify({ quando: quando(minutos), resultados });
    const { codigo, tudo, steps } = await rodarPasso("gravar", "apps/vigia/gravar.mjs", { "needs.checar.outputs.resultado": RESULTADO });
    assert.equal(codigo, 0, tudo);
    return ["schedule", "workflow_dispatch"].map((event_name) => avisos.some((condicao) => vale(condicao, { github: { event_name }, steps })));
  };
  rmSync(join(pasta, "dados.json"), { force: true });
  assert.deepEqual(await visita(50, "no-ar"), [false, false]);
  assert.deepEqual(await visita(40, "fora"), [true, true]);
  assert.deepEqual(await visita(30, "fora"), [true, false]);
  assert.deepEqual(await visita(20, "no-ar"), [false, false]);
  assert.deepEqual(await visita(10, "fora", true), [true, true]);
  assert.deepEqual(await visita(5, "fora", true), [false, false], "teste de queda não vira lembrete");

  const semFim = { site: "laflame", inicio: quando(60), fim: null, simulacao: false };
  writeFileSync(join(pasta, "dados.json"), JSON.stringify({ versao: 1, checagens: [], quedas: [semFim] }));
  assert.deepEqual(await visita(4, "no-ar"), [false, false], "site que não é mais vigiado não avisa para sempre");
  assert.deepEqual(await visita(3, "fora"), [true, true], "e não esconde a queda de um site de agora");
});

test("cada tarefa só tem a permissão de que precisa", () => {
  const permissoes = Object.fromEntries(
    Object.entries(TAREFAS).map(([nome, { texto }]) => [nome, texto.match(/^ {4}permissions:\n((?: {6}.+\n)+)/m)[1].trim().split(/\n\s+/)]),
  );
  assert.deepEqual(permissoes, {
    esperar: ["contents: read"],
    marcar: ["actions: write", "contents: read"],
    checar: ["contents: read"],
    gravar: ["contents: write"],
  });
  assert.doesNotMatch(TAREFAS.marcar.texto, /checar\.mjs|gravar\.mjs|resultado|simular|install/);
  assert.match(TAREFAS.esperar.texto, /^ {4}environment:\n {6}name: espera-da-visita\n {6}deployment: false$/m);
  assert.match(TAREFAS.gravar.texto, /^ {4}concurrency:\n {6}group: gravar\n {6}cancel-in-progress: false$/m);
  assert.doesNotMatch(VIGIA, /^concurrency:/m, "fila única prenderia o agendamento e o botão durante a espera");
  assert.match(VIGIA, /^on:\n {2}schedule:\n {4}- cron: "[1-5]?\d \* \* \* \*"$/m, "o agendamento é o resgate");
});

test("a página e o texto do projeto só prometem o que o GitHub entrega", () => {
  const pagina = ler("apps/status/index.html");
  const textos = [pagina, ler("apps/status/resumo.mjs"), ler("README.md")];
  for (const texto of textos) assert.doesNotMatch(texto, /de hora em hora|a cada hora|uma vez por hora/i);
  assert.match(pagina, /tenta visitar cada site cerca de uma vez a cada 2 horas\. Quem faz as visitas é o GitHub, que pode atrasar/);
  assert.equal(pagina.match(/depois de (\d+) horas sem visita, a página avisa/)?.[1] * HORA, PARADA_MS);
  // A espera mora no GitHub. Aqui ela só aparece escrita, e tem de ser a mesma em todo lugar.
  for (const texto of [ler("README.md"), VIGIA, ler("apps/vigia/corrente.mjs")]) {
    const esperas = [...texto.matchAll(/espera (\d+) minutos|os (\d+) minutos d/g)].map((m) => Number(m[1] ?? m[2]));
    assert.ok(esperas.length > 0);
    assert.deepEqual([...new Set(esperas)], [ESPERA]);
  }
});
