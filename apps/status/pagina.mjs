// Busca os dados e preenche a tela. Tudo entra como texto, nunca como HTML.
import { ANTERIORES, ENDERECO_DOS_DADOS, SITES } from "./configuracao.mjs";
import { validar } from "./dados.mjs";
import { INDISPONIVEL, resumir } from "./resumo.mjs";

const ATUALIZAR_MS = 5 * 60_000;
const LIMITE_MS = 15_000;

const achar = (seletor, dentro = document) => dentro.querySelector(seletor);
const campo = (dentro, nome) => achar(`[data-campo="${nome}"]`, dentro);
const quadro = achar(".estado");
const botao = achar('[data-acao="tentar"]');
const rotuloDoBotao = botao.textContent;
const ICONE_DA_QUEDA = { aberta: "fora", resolvida: "no-ar", "nao-conferido": "nao-conferido" };

// Só mexe no que mudou: sem isso, o leitor de tela repetiria tudo a cada 5 minutos.
function escrever(elemento, texto) {
  if (elemento.textContent !== texto) elemento.textContent = texto;
}

function pintar(elemento, estado, icone = estado) {
  elemento.dataset.estado = estado;
  achar("use", elemento).setAttribute("href", `#icone-${icone}`);
}

function preencherLista(nome, itens, preencher) {
  const lista = achar(`[data-lista="${nome}s"]`);
  const modelo = achar(`#modelo-${nome}`).content.firstElementChild;
  while (lista.children.length > itens.length) lista.lastElementChild.remove();
  while (lista.children.length < itens.length) lista.append(modelo.cloneNode(true));
  itens.forEach((item, posicao) => preencher(lista.children[posicao], item));
  lista.hidden = itens.length === 0;
}

function preencherSite(cartao, site) {
  pintar(cartao, site.estado);
  escrever(campo(cartao, "nome"), site.nome);
  escrever(campo(cartao, "estado"), site.rotulo);
  escrever(campo(cartao, "resposta"), site.resposta);
  escrever(campo(cartao, "checagem"), site.checagem);
  campo(cartao, "checagem").dateTime = site.checagemIso;
  escrever(campo(cartao, "disponibilidade"), site.disponibilidade);
  escrever(campo(cartao, "base"), site.base);
  escrever(campo(cartao, "link"), `Abrir ${site.nome}`);
  campo(cartao, "link").href = site.url;
}

function preencherQueda(linha, queda) {
  pintar(linha, queda.estado, ICONE_DA_QUEDA[queda.estado]);
  escrever(campo(linha, "titulo"), queda.titulo);
  escrever(campo(linha, "quando"), queda.quando);
  campo(linha, "simulacao").hidden = !queda.simulacao;
}

function mostrar({ geral, sites = [], quedas = [], anteriores = [] }, desatualizada = false) {
  pintar(quadro, geral.estado);
  escrever(campo(quadro, "titulo"), geral.titulo);
  escrever(campo(quadro, "frase"), geral.frase);
  campo(quadro, "simulacao").hidden = !geral.simulacao;
  campo(quadro, "desatualizada").hidden = !desatualizada;
  document.title = `${geral.titulo} · Sentinel`;

  const botaoTinhaFoco = document.activeElement === botao;
  botao.hidden = geral.estado !== "indisponivel";
  if (botao.hidden && botaoTinhaFoco) {
    const titulo = campo(quadro, "titulo");
    titulo.tabIndex = -1;
    titulo.focus();
  }

  achar('[data-parte="dados"]').hidden = sites.length === 0;
  achar('[data-parte="sem-quedas"]').hidden = quedas.length > 0;
  preencherLista("site", sites, preencherSite);
  preencherLista("queda", quedas, preencherQueda);
  escrever(achar('[data-parte="anteriores"]'), anteriores.join(" "));
  achar('[data-parte="anteriores"]').hidden = anteriores.length === 0;
}

async function buscar() {
  const resposta = await fetch(ENDERECO_DOS_DADOS, {
    cache: "no-store",
    credentials: "omit",
    signal: AbortSignal.timeout(LIMITE_MS),
  });
  if (!resposta.ok) throw new Error(`O arquivo respondeu ${resposta.status}`);
  return validar(await resposta.json());
}

let ultimosDados = null;
let buscando = false;

async function atualizar() {
  if (buscando) return;
  buscando = true;
  let falhou = false;
  try {
    ultimosDados = await buscar();
  } catch (erro) {
    falhou = true;
    console.warn("Não deu para ler as checagens:", erro);
  } finally {
    buscando = false;
  }
  // Se a busca falhar depois de já ter dados, eles continuam na tela com um aviso e a idade conferida de novo:
  // passadas 3 horas sem checagem nova, a página acusa a parada.
  if (ultimosDados) mostrar(resumir(ultimosDados, SITES, new Date(), ANTERIORES), falhou);
  else mostrar({ geral: INDISPONIVEL });
}

botao.addEventListener("click", async () => {
  escrever(botao, "Tentando...");
  await atualizar();
  escrever(botao, rotuloDoBotao);
});
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) atualizar();
});
window.addEventListener("online", atualizar);
setInterval(atualizar, ATUALIZAR_MS);
atualizar();
