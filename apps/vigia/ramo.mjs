// Traz e devolve o dados.json do ramo "dados", sem trocar os arquivos da pasta de trabalho.
//   node apps/vigia/ramo.mjs baixar   |   node apps/vigia/ramo.mjs enviar
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const ARQUIVO = "dados.json";
const NO_SERVIDOR = "refs/heads/dados";
const AQUI = "refs/vigia/dados";
const ROBO = {
  NOME: "github-actions[bot]",
  EMAIL: "41898282+github-actions[bot]@users.noreply.github.com",
};

// O git pede a chave a este atalho, que a lê do ambiente: ela não vai para arquivo nem para o comando.
const ATALHO = `credential.helper=!f() { echo username=x-access-token; echo "password=$CHAVE"; }; f`;

function git(argumentos, { entrada, comChave = false } = {}) {
  // O valor vazio desliga os outros guardadores de senha: só o atalho recebe a chave.
  const antes = comChave && process.env.CHAVE ? ["-c", "credential.helper=", "-c", ATALHO] : [];
  return execFileSync("git", [...antes, ...argumentos], {
    input: entrada,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["pipe", "pipe", "inherit"],
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: "0",
      GIT_AUTHOR_NAME: ROBO.NOME,
      GIT_AUTHOR_EMAIL: ROBO.EMAIL,
      GIT_COMMITTER_NAME: ROBO.NOME,
      GIT_COMMITTER_EMAIL: ROBO.EMAIL,
    },
  });
}

function baixar() {
  try {
    git(["ls-remote", "--exit-code", "origin", NO_SERVIDOR], { comChave: true });
  } catch (erro) {
    // Só o código 2 quer dizer "o ramo não existe". Falha de rede não pode virar histórico novo.
    if (erro.status !== 2) throw erro;
    console.log("O ramo de dados ainda não existe. Será criado no envio.");
    return;
  }
  git(["fetch", "--no-tags", "--depth=1", "origin", `+${NO_SERVIDOR}:${AQUI}`], { comChave: true });
  if (git(["ls-tree", "--name-only", AQUI, ARQUIVO]).trim()) {
    writeFileSync(ARQUIVO, git(["cat-file", "blob", `${AQUI}:${ARQUIVO}`]));
  }
}

function enviar() {
  const anterior = git(["for-each-ref", "--format=%(objectname)", AQUI]).trim();
  const conteudo = git(["hash-object", "-w", "--no-filters", ARQUIVO]).trim();
  const pasta = git(["mktree"], { entrada: `100644 blob ${conteudo}\t${ARQUIVO}\n` }).trim();
  if (anterior && git(["rev-parse", `${anterior}^{tree}`]).trim() === pasta) {
    console.log("Nada mudou. Nada foi enviado.");
    return;
  }
  const pais = anterior ? ["-p", anterior] : [];
  const novo = git(["commit-tree", pasta, ...pais, "-m", "Checagem dos sites"]).trim();
  // Sem força: se o ramo mudou no meio do caminho, o envio falha em vez de apagar histórico.
  git(["push", "origin", `${novo}:${NO_SERVIDOR}`], { comChave: true });
}

const acao = { baixar, enviar }[process.argv[2]];
if (!acao) throw new Error("Use: ramo.mjs baixar | enviar");
acao();
