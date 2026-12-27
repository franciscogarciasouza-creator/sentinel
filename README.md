# Sentinel

Uma página pública que responde a uma pergunta: **os sites estão no ar?**

De hora em hora, o Sentinel visita dois sites, guarda o resultado e mostra o estado atual, a disponibilidade e o histórico de quedas. Quando uma queda começa, o dono recebe um e-mail.

**Sites vigiados:** [LaFlame](https://laflame-chi.vercel.app) e [Noxy Digital](https://noxydigital.netlify.app).

## Para quem

- **Dono dos sites:** sabe da queda antes de alguém reclamar.
- **Quem visita:** vê um monitor funcionando com dados reais, sem conta e sem poder alterar nada.

## Como funciona

```mermaid
flowchart LR
  A[GitHub Actions, de hora em hora] --> B[Visita os sites]
  B --> C[Grava no ramo dados]
  C --> D[A página lê e mostra]
  C --> E[Queda nova: e-mail do GitHub]
```

Sem servidor, sem banco e sem biblioteca externa: só Node.js, HTML, CSS e JavaScript.

| Pasta | O que faz |
|---|---|
| `apps/vigia` | Checa os sites, grava o histórico e tem os testes |
| `apps/status` | A página, a lista de sites e o endereço do histórico |
| `packages/engines/health` | Confere endereço, certificado e resposta de um site |
| `.github/workflows` | O agendamento e os testes automáticos |

## Decisões que evitam alarme falso

- Um site só conta como fora depois de falhar **duas vezes**, com 30 segundos entre elas.
- Se nenhum site responde, o vigia confere a própria internet antes de acusar queda.
- Erro do vigia aparece como "Não conferido" e nunca abre nem fecha uma queda.
- Sem checagem há mais de 3 horas, a página mostra "Checagem parada" e não diz que os sites estão no ar.
- Queda simulada, usada para testar o aviso, aparece marcada e fica fora da conta de disponibilidade.

## Segurança

- A tarefa que visita os sites não pode gravar. A que grava não visita os sites nem instala nada.
- As ações do GitHub usadas na automação ficam presas ao código exato da versão.
- Histórico corrompido para a gravação em vez de ser sobrescrito.
- A página trata tudo como texto e só aceita dados no formato esperado.

## Rodar no computador

Precisa só do Node.js 24.

```bash
node apps/vigia/abrir.mjs   # checa os sites e abre em http://localhost:4173
node --test                 # roda os testes
```

## Limites

- Queda mais curta que uma hora pode passar sem ser vista.
- O GitHub pode atrasar o agendamento e o desliga após 60 dias sem atividade no repositório.
- Um site que bloqueie robôs (erro 403 ou 429) conta como fora do ar.
