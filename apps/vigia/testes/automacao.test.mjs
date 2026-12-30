// Executa os comandos do próprio vigia.yml contra um repositório git local descartável.
import assert from "node:assert/strict";
import processos, { execFileSync, spawnSync } from "node:child_process";
import { once } from "node:events";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import { baixar } from "../ramo.mjs";

const RAIZ = fileURLToPath(new URL("../../../", import.meta.url));
const ler = (nome) => readFileSync(join(RAIZ, ".github/workflows", nome), "utf8").replaceAll("\r\n", "\n");
const VIGIA = ler("vigia.yml");
const CI = ler("ci.yml");
const TAREFA_GRAVAR = VIGIA.slice(VIGIA.indexOf("\n  gravar:\n"));

const pasta = mkdtempSync(join(tmpdir(), "vigia-ramo-"));
after(() => rmSync(pasta, { recursive: true, force: true }));
const REMOTO = join(pasta, "remoto.git");
const git = (onde, ...argumentos) => execFileSync("git", ["-C", onde, "-c", "core.autocrlf=false", ...argumentos], { encoding: "utf8" });

execFileSync("git", ["init", "--quiet", "--bare", "--initial-branch=main", REMOTO]);
const base = join(pasta, "base");
mkdirSync(join(base, "apps/vigia"), { recursive: true });
for (const arquivo of ["apps/vigia/ramo.mjs", "apps/vigia/gravar.mjs", "apps/status"]) {
  cpSync(join(RAIZ, arquivo), join(base, arquivo), { recursive: true });
}
git(pasta, "init", "--quiet", "--initial-branch=main", base);
git(base, "add", ".");
git(base, "-c", "user.name=teste", "-c", "user.email=teste@example.invalid", "commit", "--quiet", "-m", "codigo");
git(base, "push", "--quiet", REMOTO, "main");

const comandos = [...TAREFA_GRAVAR.matchAll(/^ {8}run: (.+)$/gm)].map(([, comando]) => comando);

let execucoes = 0;
/** Uma execução da tarefa gravar: clone novo, como no GitHub, e os passos na ordem do arquivo. */
function executar(minuto, estado, { simulacao = false, antesDeEnviar } = {}) {
  const clone = join(pasta, `execucao-${++execucoes}`);
  execFileSync("git", ["clone", "--quiet", "--depth=1", `file://${REMOTO.replaceAll("\\", "/")}`, clone]);
  const saida = join(pasta, `saida-${execucoes}`);
  writeFileSync(saida, "");
  const quando = new Date(Date.now() - 3_600_000 + minuto * 60_000).toISOString();
  const env = {
    ...process.env,
    GITHUB_OUTPUT: saida,
    RESULTADO: JSON.stringify({
      quando,
      resultados: [
        { site: "laflame", estado, ms: null, simulacao },
        { site: "noxy-digital", estado: "no-ar", ms: 200, simulacao: false },
      ],
    }),
  };
  const passo = (comando) => {
    const [programa, ...argumentos] = comando.split(" ");
    const { status, stderr } = spawnSync(programa, argumentos, { cwd: clone, env, encoding: "utf8" });
    return { status, stderr };
  };
  const [baixar, juntar, enviar] = comandos;
  for (const comando of [baixar, juntar, enviar]) {
    if (comando === enviar) antesDeEnviar?.();
    const { status, stderr } = passo(comando);
    if (status !== 0) return { falhouEm: comando, stderr };
  }
  // O último passo só roda, e só falha, quando queda_nova é "true".
  return { falhouEm: readFileSync(saida, "utf8").includes("queda_nova=true") ? "aviso" : null };
}
const noRamo = () => JSON.parse(git(REMOTO, "show", "dados:dados.json"));
const quantos = () => Number(git(REMOTO, "rev-list", "--count", "dados"));

test("do ramo inexistente à queda resolvida, falhando só na abertura", () => {
  assert.equal(executar(1, "no-ar").falhouEm, null);
  assert.equal(quantos(), 1);
  assert.equal(git(REMOTO, "ls-tree", "-r", "--name-only", "dados").trim(), "dados.json");
  assert.match(git(REMOTO, "log", "-1", "--format=%an <%ae>", "dados"), /^github-actions\[bot\] <41898282\+/);

  assert.equal(executar(2, "fora", { simulacao: true }).falhouEm, "aviso");
  assert.equal(noRamo().quedas[0].fim, null, "a queda já está gravada quando a execução falha");
  assert.equal(executar(3, "fora", { simulacao: true }).falhouEm, null);
  assert.equal(executar(4, "no-ar").falhouEm, null);

  const { checagens, quedas } = noRamo();
  assert.equal(checagens.length, 8);
  assert.equal(quedas.length, 1);
  assert.equal(quedas[0].simulacao, true);
  assert.notEqual(quedas[0].fim, null);
  assert.equal(quantos(), 4);
  assert.equal(git(REMOTO, "rev-list", "--count", "main").trim(), "1", "o ramo do código não foi tocado");
});

test("ramo que mudou no meio do caminho não é atropelado", () => {
  const antes = noRamo().checagens.length;
  const saida = executar(5, "no-ar", { antesDeEnviar: () => executar(6, "no-ar") });
  assert.match(saida.falhouEm, /enviar/);
  assert.equal(noRamo().checagens.length, antes + 2);
});

test("histórico corrompido no ramo para a execução e continua como estava", () => {
  const clone = join(pasta, "estrago");
  execFileSync("git", ["clone", "--quiet", "--branch=dados", REMOTO, clone]);
  writeFileSync(join(clone, "dados.json"), '{"versao":1,"chec');
  git(clone, "-c", "user.name=teste", "-c", "user.email=teste@example.invalid", "commit", "-qam", "estrago");
  git(clone, "push", "--quiet", "origin", "dados");
  const antes = git(REMOTO, "rev-parse", "dados");
  const saida = executar(7, "no-ar");
  assert.match(saida.falhouEm, /gravar\.mjs/);
  assert.match(saida.stderr, /corrompido/);
  assert.equal(git(REMOTO, "rev-parse", "dados"), antes);
});

/** Baixa numa pasta nova, sem esperar de verdade: "naPausa" recebe o número da pausa. Devolve as pausas pedidas. */
async function baixarDe(origem, { naPausa, prazo } = {}) {
  const clone = join(pasta, `download-${++execucoes}`);
  git(pasta, "init", "--quiet", clone);
  git(clone, "remote", "add", "origin", origem);
  const pausas = [];
  const daqui = process.cwd();
  process.chdir(clone);
  let erro = null;
  try {
    await baixar({
      prazo,
      pausa: async (ms) => {
        const vez = pausas.push(ms);
        naPausa?.(vez, clone);
      },
    });
  } catch (falha) {
    erro = falha;
  } finally {
    process.chdir(daqui);
  }
  const arquivo = join(clone, "dados.json");
  return { pausas, erro, historico: existsSync(arquivo) ? readFileSync(arquivo, "utf8") : null };
}

test("se a rede falha ao baixar o histórico, tenta de novo e segue com ele inteiro", async () => {
  // Primeiro o servidor some; depois responde, mas o histórico não desce; na terceira dá certo.
  const cheio = join(pasta, "cheio");
  const manco = join(pasta, "manco.git");
  const gravado = '{"versao":1,"checagens":[],"quedas":[]}\n';
  git(pasta, "init", "--quiet", "--initial-branch=dados", cheio);
  writeFileSync(join(cheio, "dados.json"), gravado);
  git(cheio, "add", ".");
  git(cheio, "-c", "user.name=teste", "-c", "user.email=teste@example.invalid", "commit", "--quiet", "-m", "historico");
  git(pasta, "clone", "--quiet", "--bare", cheio, manco);
  const codigo = git(manco, "rev-parse", "dados:dados.json").trim();
  const objeto = join(manco, "objects", codigo.slice(0, 2), codigo.slice(2));
  renameSync(objeto, `${objeto}.fora`);
  const { pausas, erro, historico } = await baixarDe(join(pasta, "nao-existe.git"), {
    naPausa: (vez, clone) => (vez === 1 ? git(clone, "remote", "set-url", "origin", `file://${manco.replaceAll("\\", "/")}`) : renameSync(`${objeto}.fora`, objeto)),
  });
  assert.equal(erro, null);
  assert.deepEqual(pausas, [20_000, 20_000]);
  assert.equal(historico, gravado);
});

test("com o servidor mudo do começo ao fim, baixar o histórico desiste antes de acabar o tempo da tarefa", async (t) => {
  // O git é de mentira: só anota o prazo que recebeu. O download falha sempre, e o pior caso são todos os prazos mais as pausas.
  const prazos = [];
  const pausas = [];
  t.mock.method(processos, "execFileSync", (_, argumentos, { timeout }) => {
    prazos.push(timeout);
    if (argumentos.includes("fetch")) throw new Error("servidor mudo");
    return "";
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(baixar({ pausa: async (ms) => pausas.push(ms) }), /servidor mudo/);
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
  assert.equal(prazos.length, 6, "três vezes: perguntar pelo ramo e baixar");
  for (const prazo of prazos) assert.ok(prazo >= 10_000, `prazo de ${prazo} ms`);
  const segundos = [...prazos, ...pausas].reduce((soma, ms) => soma + ms, 0) / 1000;
  const tarefas = VIGIA.split(/\n {2}(?=\w+:\n)/).filter((tarefa) => tarefa.includes("run: node apps/vigia/ramo.mjs baixar"));
  assert.equal(tarefas.length, 2);
  for (const tarefa of tarefas) {
    const limite = Number(tarefa.match(/^ {4}timeout-minutes: (\d+)$/m)[1]) * 60;
    assert.ok(segundos <= limite - 60, `${segundos} s, e a tarefa acaba em ${limite} s`);
  }
});

test("servidor fora do alcance ou mudo para a execução na terceira vez, em vez de começar histórico novo", async (t) => {
  // O servidor mudo vive à parte, porque o git trava este processo. Ele desliga em 10 s: sem o prazo, o teste falha em vez de ficar parado para sempre.
  const mudo = new Worker(
    `const servidor = require("node:net").createServer((ligacao) => {
      ligacao.on("error", () => {});
      setTimeout(() => ligacao.destroy(), 10_000);
    });
    servidor.listen(0, "127.0.0.1", () => require("node:worker_threads").parentPort.postMessage(servidor.address().port));`,
    { eval: true },
  );
  t.after(() => mudo.terminate());
  const [porta] = await once(mudo, "message");
  for (const origem of [join(pasta, "nao-existe.git"), `git://127.0.0.1:${porta}/x`]) {
    const { pausas, erro, historico } = await baixarDe(origem, { prazo: 1500 });
    assert.ok(erro, origem);
    if (origem.startsWith("git:")) assert.equal(erro.code, "ETIMEDOUT", "quem desistiu foi o prazo, não o servidor");
    assert.deepEqual(pausas, [20_000, 20_000], origem);
    assert.equal(historico, null);
  }
});

test("ramo que ainda não existe não é falha: segue na hora, sem repetir", async () => {
  const novo = join(pasta, "novo.git");
  execFileSync("git", ["init", "--quiet", "--bare", novo]);
  assert.deepEqual(await baixarDe(novo), { pausas: [], erro: null, historico: null });
});

test("travas da automação", () => {
  assert.match(VIGIA, /^permissions: \{\}$/m);
  assert.doesNotMatch(VIGIA, /^ {2}(push|pull_request)/m);
  assert.equal(VIGIA.match(/contents: write/g).length, 1);
  assert.match(TAREFA_GRAVAR, /contents: write/);
  assert.doesNotMatch(TAREFA_GRAVAR, /install|setup-node|checar\.mjs/);
  assert.match(VIGIA, /cancel-in-progress: false/);
  assert.match(TAREFA_GRAVAR, /if: steps\.juntar\.outputs\.queda_nova == 'true'\n {8}run: .+ && exit 1\n$/);
  assert.match(CI, /^permissions:\n {2}contents: read$/m);
  for (const texto of [VIGIA, CI]) {
    for (const [, peca] of texto.matchAll(/uses: (.+)/g)) assert.match(peca, /@[0-9a-f]{40} # v/);
    assert.equal(texto.match(/persist-credentials: false/g).length, texto.match(/actions\/checkout@/g).length);
    for (const [, comando] of texto.matchAll(/run: (.+)/g)) assert.doesNotMatch(comando, /\$\{\{/);
  }
});
