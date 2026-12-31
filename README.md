# Sentinel

Uma página pública que responde a uma pergunta: **os sites estão no ar?**

O Sentinel tenta visitar dois sites cerca de uma vez a cada 2 horas, guarda o resultado e mostra o estado atual, a disponibilidade e o histórico de quedas. Quando a visita do agendamento encontra um site fora do ar, o dono recebe um e-mail.

**Sites vigiados:** [Melt](https://melt-loja.vercel.app) e [Noxy Digital](https://noxydigital.netlify.app). Os endereços ficam em `apps/status/configuracao.mjs`.

A LaFlame foi vigiada antes da Melt. O histórico dela continua guardado e aparece à parte, fora da conta dos sites de agora.

## Para quem

- **Dono dos sites:** vê a queda na página e recebe um e-mail.
- **Quem visita:** vê um monitor funcionando com dados reais, sem conta e sem poder alterar nada.

## Como funciona

```mermaid
flowchart LR
  A[Agendamento do GitHub] --> B[Visita os sites]
  B --> F[Marca a próxima visita]
  F -->|espera 120 minutos| B
  B --> C[Grava no ramo dados]
  C --> D[A página lê e mostra]
  C --> E[Site fora do ar: e-mail do GitHub]
```

Sem servidor, sem banco e sem biblioteca externa: só Node.js, HTML, CSS e JavaScript.

| Pasta | O que faz |
|---|---|
| `apps/vigia` | Checa os sites, grava o histórico e tem os testes |
| `apps/status` | A página, a lista de sites e o endereço do histórico |
| `packages/engines/health` | Confere endereço, certificado e resposta de um site |
| `.github/workflows` | O agendamento e os testes automáticos |

De onde vêm o ícone, os sinais, o visual e as letras: [CREDITOS.md](CREDITOS.md).

## Por que uma visita marca a próxima

O agendamento do GitHub pode atrasar ou ser pulado. Aqui, pedindo uma visita por hora, chegavam de 3 a 4 por dia.
Por isso cada visita pede a seguinte, que espera 120 minutos sem máquina ligada. O agendamento ficou como resgate.

- A espera fica no ambiente `espera-da-visita`, nas configurações do repositório. Sem ela, a corrente para em vez de disparar sem fim.
- Se outra visita aconteceu há menos de 50 minutos, a que estava marcada termina sem visitar e sem marcar outra.

## Decisões que evitam alarme falso

- Um site só conta como fora depois de falhar **duas vezes**, com 30 segundos entre elas.
- Se nenhum site responde, o vigia confere a própria internet antes de acusar queda.
- Erro do vigia aparece como "Não conferido" e nunca abre nem fecha uma queda.
- Sem checagem há mais de 3 horas, a página mostra "Checagem parada" e não diz que os sites estão no ar.
- Queda simulada, usada para testar o aviso, aparece marcada e fica fora da conta de disponibilidade.

## Segurança

- A tarefa que visita os sites não pode gravar nem disparar nada. A que grava não visita os sites nem instala nada. A que marca a próxima visita não faz nenhuma das duas coisas.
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

- Queda entre duas visitas pode passar sem ser vista.
- Se a corrente de visitas parar, ela só recomeça na próxima visita do agendamento, que pode levar horas. Enquanto isso a página mostra "Checagem parada".
- O e-mail sai na visita do agendamento, não na marcada pelo robô: também pode levar horas.
- O GitHub desliga o agendamento após 60 dias sem atividade no repositório.
- Um site que bloqueie robôs (erro 403 ou 429) conta como fora do ar.
