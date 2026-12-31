// Lugar único dos sites vigiados e do endereço do histórico. A página e o vigia leem daqui.

const ENDERECO_DA_MELT = "https://melt-loja.vercel.app";

export const SITES = [
  { id: "melt", nome: "Melt", url: ENDERECO_DA_MELT },
  { id: "noxy-digital", nome: "Noxy Digital", url: "https://noxydigital.netlify.app" },
];

// Já foram vigiados e não são mais. O histórico deles aparece à parte e não conta para os sites de agora.
export const ANTERIORES = [{ id: "laflame", nome: "LaFlame" }];

// Repositório público que guarda o histórico no ramo "dados".
const REPOSITORIO = "franciscogarciasouza-creator/sentinel";

export const ENDERECO_DOS_DADOS =
  globalThis.location?.hostname === "localhost"
    ? "/dados.json"
    : `https://raw.githubusercontent.com/${REPOSITORIO}/dados/dados.json`;
