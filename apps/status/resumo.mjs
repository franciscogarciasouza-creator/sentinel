// Transforma os dados no que a tela mostra. Só contas e textos: não mexe na página.
// Nenhum texto do arquivo chega à tela: nomes e links vêm da configuração, frases vêm daqui.

const MINUTO = 60_000;
const HORA = 60 * MINUTO;
const DIA = 24 * HORA;
export const PARADA_MS = 3 * HORA;
const FOLGA_DO_RELOGIO_MS = 10 * MINUTO;
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

const ESTADO_DO_SITE = {
  "no-ar": "No ar",
  atencao: "No ar, com atenção",
  fora: "Fora do ar",
  "nao-conferido": "Não conferido",
  parada: "Sem checagem recente",
  "sem-dados": "Ainda sem checagem",
};

export const INDISPONIVEL = {
  estado: "indisponivel",
  titulo: "Histórico indisponível",
  frase: "Não deu para abrir o arquivo das checagens. Isso não quer dizer que os sites caíram.",
};
const SEM_DADOS = {
  estado: "sem-dados",
  titulo: "Ainda sem dados",
  frase: "A primeira checagem ainda não rodou. Ela pode demorar algumas horas.",
};

const plural = (n, um, muitos) => `${n.toLocaleString("pt-BR")} ${n === 1 ? um : muitos}`;
const juntarNomes = (nomes, antes = "") => nomes.map((nome) => antes + nome).join(" e ");

/** "hoje, 14:17", "ontem, 14:17" ou "8 jan, 14:17", no fuso de quem abre a página. */
export function dizerHorario(iso, agora, ligacao = ", ") {
  const data = new Date(iso);
  const hora = `${String(data.getHours()).padStart(2, "0")}:${String(data.getMinutes()).padStart(2, "0")}`;
  const ontem = new Date(agora);
  ontem.setDate(ontem.getDate() - 1);
  let dia = `${data.getDate()} ${MESES[data.getMonth()]}`;
  if (data.toDateString() === agora.toDateString()) dia = "hoje";
  else if (data.toDateString() === ontem.toDateString()) dia = "ontem";
  else if (data.getFullYear() !== agora.getFullYear()) dia += ` de ${data.getFullYear()}`;
  return dia + ligacao + hora;
}

function dizerDuracao(ms) {
  if (ms < HORA) return `${Math.max(1, Math.round(ms / MINUTO))} min`;
  if (ms < 2 * DIA) return `${Math.round(ms / HORA)} h`;
  return `${Math.round(ms / DIA)} dias`;
}

function dizerHaQuanto(ms) {
  return ms < 2 * DIA ? plural(Math.floor(ms / HORA), "hora", "horas") : `${Math.floor(ms / DIA)} dias`;
}

function dizerResposta({ estado, ms }) {
  if (estado === "nao-conferido" || estado === "parada") return "Sem medida";
  if (estado === "fora") return ms === null ? "Sem resposta" : "Respondeu com erro";
  if (ms === null) return "Sem medida";
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;
}

/** Simulação e "não conferido" ficam fora da conta. Arredonda para baixo: 100% só sem nenhuma falha. */
export function medirDisponibilidade(checagens) {
  const contadas = checagens.filter((checagem) => !checagem.simulacao && checagem.estado !== "nao-conferido");
  if (contadas.length === 0) return { disponibilidade: "Sem medida", base: "Nenhuma checagem na conta" };
  const boas = contadas.filter((checagem) => checagem.estado !== "fora").length;
  const horarios = contadas.map((checagem) => Date.parse(checagem.quando)).sort((a, b) => a - b);
  const dias = Math.max(1, Math.ceil((horarios.at(-1) - horarios[0]) / DIA));
  const porcentagem = Math.floor((boas * 1000) / contadas.length) / 10;
  return {
    disponibilidade: `${porcentagem.toLocaleString("pt-BR")}%`,
    base: `${plural(contadas.length, "checagem", "checagens")} em ${plural(dias, "dia", "dias")}`,
  };
}

/** Frase curta sobre os sites que não são o assunto principal. */
function dizerOutros(sites) {
  const frases = {
    "no-ar": (nome) => `${nome} está no ar.`,
    atencao: (nome) => `${nome} está no ar, com atenção.`,
    "nao-conferido": (nome) => `${nome}: não conferido.`,
    fora: (nome) => `${nome} está em teste de queda.`,
    "sem-dados": (nome) => `${nome}: ainda sem checagem.`,
  };
  return sites.map((site) => frases[site.estado](site.nome)).join(" ");
}

function resumirGeral(sites, ultima, agora) {
  const quando = dizerHorario(ultima, agora, " às ");
  const nomes = (lista) => juntarNomes(lista.map((site) => site.nome));
  const grupo = (teste) => [sites.filter(teste), sites.filter((site) => !teste(site))];

  const [reais, semReais] = grupo((site) => site.estado === "fora" && !site.simulacao);
  if (reais.length) {
    return {
      estado: "fora",
      titulo: `${nomes(reais)} fora do ar`,
      frase: `${reais.length === 1 ? "Falhou" : "Falharam"} em duas tentativas ${quando}. ${dizerOutros(semReais)}`.trim(),
    };
  }
  const [simulados, semSimulados] = grupo((site) => site.estado === "fora");
  if (simulados.length) {
    const deQuem = juntarNomes(simulados.map((site) => site.nome), "da ");
    return {
      estado: "fora",
      simulacao: true,
      titulo: "Testando uma queda",
      frase: `A queda ${deQuem} é de mentira, para provar que o aviso funciona. ${dizerOutros(semSimulados)}`.trim(),
    };
  }
  const [comAtencao, semAtencao] = grupo((site) => site.estado === "atencao");
  if (comAtencao.length) {
    const comeco =
      comAtencao.length === 1
        ? `${nomes(comAtencao)} abre, mas está lenta ou com aviso no certificado de segurança.`
        : `${nomes(comAtencao)} abrem, mas com lentidão ou aviso no certificado de segurança.`;
    const outros = dizerOutros(semAtencao.filter((site) => site.estado !== "no-ar"));
    return { estado: "atencao", titulo: "No ar, com atenção", frase: `${comeco} ${outros}`.trim() };
  }
  const [semConferir, conferidos] = grupo((site) => site.estado === "nao-conferido");
  if (semConferir.length) {
    const queda = semConferir.some((site) => site.quedaAberta)
      ? "A queda que já estava aberta segue sem fim confirmado."
      : "Isso não conta como queda.";
    return {
      estado: "nao-conferido",
      titulo: `${nomes(semConferir)}: não conferido`,
      frase: `A checagem deu erro do nosso lado. ${queda} ${dizerOutros(conferidos)}`.trim(),
    };
  }
  const [novos, jaVisitados] = grupo((site) => site.estado === "sem-dados");
  if (novos.length) {
    return {
      estado: "sem-dados",
      titulo: `${nomes(novos)}: ainda sem checagem`,
      frase: `A primeira visita pode demorar algumas horas. ${dizerOutros(jaVisitados)}`.trim(),
    };
  }
  return {
    estado: "no-ar",
    titulo: "Tudo no ar",
    frase: `Os ${sites.length} sites responderam na última checagem, ${quando}.`,
  };
}

function resumirQueda(queda, site, agora) {
  const aberta = queda.fim === null;
  const inicio = dizerHorario(queda.inicio, agora);
  const tipo = queda.simulacao ? "queda simulada" : "queda";
  let titulo = `${site.nome}: ${tipo} resolvida`;
  let quando = "";
  if (!aberta) {
    const duracao = dizerDuracao(Date.parse(queda.fim) - Date.parse(queda.inicio));
    quando = `Durou cerca de ${duracao}. De ${inicio} a ${dizerHorario(queda.fim, agora)}.`;
  } else if (site.encerrado) {
    titulo = `${site.nome}: ${tipo} sem fim confirmado`;
    quando = `Começou ${inicio}. O site deixou de ser vigiado antes de dar para saber se acabou.`;
  } else if (site.estado === "fora") {
    titulo = queda.simulacao ? `${site.nome}: queda simulada aberta` : `${site.nome}: fora do ar agora`;
    quando = `Começou ${inicio}. Já dura cerca de ${dizerDuracao(agora - Date.parse(queda.inicio))}.`;
  } else {
    // Checagem parada ou não conferida: não dá para afirmar que continua fora.
    titulo = `${site.nome}: ${tipo} sem fim confirmado`;
    quando = `Começou ${inicio}. Falta uma checagem para saber se acabou.`;
  }
  // Só site vigiado agora pode ter queda aberta.
  const semFim = site.encerrado ? "nao-conferido" : "aberta";
  return { estado: aberta ? semFim : "resolvida", titulo, quando, simulacao: queda.simulacao };
}

/** Site que deixou de ser vigiado: conta própria e só o que já estava gravado, nunca se está no ar agora. */
function resumirAnterior({ nome, checagens, ultima }, agora) {
  const { disponibilidade, base } = medirDisponibilidade(checagens);
  return (
    `${nome}: vigia encerrada. A última checagem foi ${dizerHorario(ultima.quando, agora, " às ")}. ` +
    `Disponibilidade até lá: ${disponibilidade.toLowerCase()} (${base.toLowerCase()}), fora da conta dos sites de agora.`
  );
}

export function resumir(dados, sites, agora = new Date(), anteriores = []) {
  const lerSite = (site) => {
    const checagens = dados.checagens.filter((checagem) => checagem.site === site.id);
    const ultima = checagens.reduce((maior, item) => (!maior || item.quando > maior.quando ? item : maior), null);
    const quedaAberta = dados.quedas.find((queda) => queda.site === site.id && queda.fim === null);
    return { ...site, checagens, ultima, quedaAberta };
  };
  const vistos = sites.map(lerSite);
  const horarios = vistos.flatMap((site) => (site.ultima ? [site.ultima.quando] : [])).sort();
  if (horarios.length === 0) return { geral: SEM_DADOS, sites: [], quedas: [] };

  // Vale a mais antiga: se um dos sites ficou para trás, a checagem dele parou.
  const [ultima] = horarios;
  const idade = agora - Date.parse(ultima);
  const parada = idade > PARADA_MS;
  const relogioErrado = agora - Date.parse(horarios.at(-1)) < -FOLGA_DO_RELOGIO_MS;

  const prontos = vistos.map((site) => {
    let estado = site.ultima?.estado ?? "sem-dados";
    if (relogioErrado) estado = "nao-conferido";
    if (parada) estado = "parada";
    const simulacao = estado === "fora" && site.quedaAberta?.simulacao === true;
    return {
      nome: site.nome,
      url: site.url,
      estado,
      simulacao,
      quedaAberta: site.quedaAberta !== undefined,
      rotulo: ESTADO_DO_SITE[estado] + (simulacao ? " (simulação)" : ""),
      resposta: dizerResposta({ estado, ms: site.ultima?.ms ?? null }),
      checagem: site.ultima ? dizerHorario(site.ultima.quando, agora) : "Nenhuma",
      checagemIso: site.ultima?.quando ?? "",
      ...medirDisponibilidade(site.checagens),
    };
  });

  let geral;
  if (parada) {
    geral = {
      estado: "parada",
      titulo: "Checagem parada",
      frase: `A última foi ${dizerHorario(ultima, agora, " às ")}, há ${dizerHaQuanto(idade)}. Não dá para dizer se os sites estão no ar agora.`,
    };
  } else if (relogioErrado) {
    geral = {
      estado: "nao-conferido",
      titulo: "Confira a hora do seu aparelho",
      frase: "Ele está atrasado em relação à última checagem. Assim não dá para saber se ela é recente.",
    };
  } else {
    geral = resumirGeral(prontos, ultima, agora);
  }

  const porId = new Map([
    ...anteriores.map((site) => [site.id, { ...site, encerrado: true }]),
    ...sites.map((site, posicao) => [site.id, prontos[posicao]]),
  ]);
  const abertaAgora = (queda) => queda.fim === null && !porId.get(queda.site).encerrado;
  const quedas = dados.quedas
    .filter((queda) => porId.has(queda.site))
    .sort((a, b) => abertaAgora(b) - abertaAgora(a) || b.inicio.localeCompare(a.inicio))
    .map((queda) => resumirQueda(queda, porId.get(queda.site), agora));
  const encerrados = anteriores.map(lerSite).filter((site) => site.ultima);
  return { geral, sites: prontos, quedas, anteriores: encerrados.map((site) => resumirAnterior(site, agora)) };
}
