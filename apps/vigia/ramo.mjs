// Traz e devolve o dados.json do ramo "dados", sem trocar os arquivos da pasta de trabalho.
//   node apps/vigia/ramo.mjs baixar   |   node apps/vigia/ramo.mjs enviar
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { setTimeout as esperar } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const ARQUIVO = "dados.json";
const NO_SERVIDOR = "refs/heads/dados";
const AQUI = "refs/vigia/dados";
// As três tentativas de baixar cabem nos 5 minutos da tarefa, mesmo com o servidor mudo em todas.
const TENTATIVAS = 3;
const PAUSA_MS = 20_000;
const PRAZO_MS = 30_000;
const ROBO = {
  NOME: "github-actions[bot]",
  EMAIL: "41898282+github-actions[bot]@users.noreply.github.com",
};

// O git pede a chave a este atalho, que a lê do ambiente: ela não vai para arquivo nem para o comando.
const ATALHO = `credential.helper=!f() { echo username=x-access-token; echo "password=$CHAVE"; }; f`;

function git(argumentos, { entrada, comChave = false, prazo } = {}) {
  // O valor vazio desliga os outros guardadores de senha: só o atalho recebe a chave.
  const antes = comChave && process.env.CHAVE ? ["-c", "credential.helper=", "-c", ATALHO] : [];
  return execFileSync("git", [...antes, ...argumentos], {
    input: entrada,
    timeout: prazo,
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

function ramoExiste(prazo) {
  try {
    git(["ls-remote", "--exit-code", "origin", NO_SERVIDOR], { comChave: true, prazo });
    return true;
  } catch (erro) {
    // Só o código 2 quer dizer "o ramo não existe". Falha de rede não pode virar histórico novo.
    if (erro.status !== 2) throw erro;
    return false;
  }
}

/** Traz o histórico. Se a rede falhar, tenta de novo: sem histórico, a visita marcada para e a corrente quebra. */
export async function baixar({ pausa = esperar, prazo = PRAZO_MS } = {}) {
  let existe;
  for (let tentativa = 1; ; tentativa++) {
    try {
      existe = ramoExiste(prazo);
      if (existe) git(["fetch", "--no-tags", "--depth=1", "origin", `+${NO_SERVIDOR}:${AQUI}`], { comChave: true, prazo });
      break;
    } catch (erro) {
      if (tentativa === TENTATIVAS) throw erro;
      console.log("O histórico não desceu. Tentando de novo.");
      await pausa(PAUSA_MS);
    }
  }
  if (!existe) {
    console.log("O ramo de dados ainda não existe. Será criado no envio.");
    return;
  }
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

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const acao = { baixar, enviar }[process.argv[2]];
  if (!acao) throw new Error("Use: ramo.mjs baixar | enviar");
  await acao();
}
