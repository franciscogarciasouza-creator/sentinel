// Lugar único dos sites vigiados e do endereço do histórico. A página e o vigia leem daqui.

export const SITES = [
  { id: "laflame", nome: "LaFlame", url: "https://laflame-chi.vercel.app" },
  { id: "noxy-digital", nome: "Noxy Digital", url: "https://noxydigital.netlify.app" },
];

// Repositório público que guarda o histórico no ramo "dados".
const REPOSITORIO = "franciscogarciasouza-creator/sentinel";

export const ENDERECO_DOS_DADOS =
  globalThis.location?.hostname === "localhost"
    ? "/dados.json"
    : `https://raw.githubusercontent.com/${REPOSITORIO}/dados/dados.json`;
