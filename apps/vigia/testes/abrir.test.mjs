// Sobe o servidor local de verdade, sem visitar os sites, e tenta derrubá-lo.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { request } from "node:http";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const PORTA = 4199;
const servidor = spawn(process.execPath, [fileURLToPath(new URL("../abrir.mjs", import.meta.url))], {
  env: { ...process.env, PORTA: String(PORTA), SEM_CHECAR: "1" },
});
after(() => servidor.kill());

/** Usa o endereço cru: o fetch arrumaria o caminho antes de enviar. */
const pedir = (path) =>
  new Promise((resolver, recusar) => {
    request({ host: "localhost", port: PORTA, path }, (resposta) => {
      resposta.resume();
      resolver(resposta.statusCode);
    })
      .on("error", recusar)
      .end();
  });

test("endereço estranho recebe erro e o servidor continua de pé", async () => {
  await once(servidor.stdout, "data");
  assert.equal(await pedir("//"), 400);
  assert.equal(await pedir("/../../vigia/checar.mjs"), 404);
  assert.equal(await pedir("/"), 200);
});
