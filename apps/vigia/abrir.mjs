// Abre a página no computador: checa os sites de verdade, grava num arquivo local e mostra o resultado.
//   node apps/vigia/abrir.mjs
// Para testar: PORTA, DADOS (outro arquivo), SEM_CHECAR=1 e SIMULAR_QUEDA=laflame.
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { basename, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checar } from "./checar.mjs";
import { gravar } from "./gravar.mjs";

const PORTA = Number(process.env.PORTA ?? 4173);
const PASTA = fileURLToPath(new URL("../status/", import.meta.url));
const DADOS = process.env.DADOS ?? fileURLToPath(new URL("dados.json", import.meta.url));
const TIPOS = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};
// Os mesmos cabeçalhos da publicação, para um bloqueio de segurança aparecer já aqui.
const { headers: regras } = JSON.parse(await readFile(join(PASTA, "vercel.json"), "utf8"));

const servidor = createServer(async (pedido, resposta) => {
  if (!URL.canParse(pedido.url, "http://localhost")) {
    resposta.statusCode = 400;
    resposta.end("Endereço inválido");
    return;
  }
  const { pathname } = new URL(pedido.url, "http://localhost");
  for (const { source, headers } of regras) {
    if (new RegExp(`^${source}$`).test(pathname)) for (const { key, value } of headers) resposta.setHeader(key, value);
  }
  // A página não tem subpastas: usar só o nome do arquivo impede sair da pasta dela.
  const nome = pathname === "/" ? "index.html" : basename(pathname);
  try {
    const conteudo = await readFile(nome === "dados.json" ? DADOS : join(PASTA, nome));
    resposta.setHeader("Content-Type", TIPOS[extname(nome)] ?? "application/octet-stream");
    resposta.end(conteudo);
  } catch {
    resposta.statusCode = 404;
    resposta.end("Não encontrado");
  }
});

if (!process.env.SEM_CHECAR) {
  console.log("Checando os sites. Se algum falhar, a segunda tentativa leva mais 30 segundos.");
  gravar(DADOS, JSON.stringify(await checar({ simular: process.env.SIMULAR_QUEDA })));
}
servidor.listen(PORTA, "localhost", () => console.log(`Abra http://localhost:${PORTA} (Ctrl+C encerra)`));
