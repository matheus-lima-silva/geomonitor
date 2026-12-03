# MCP do GeoMonitor

> Plano (2026-12-03). **Fase 1 implementada** (ferramentas de leitura, ver [../mcp-geomonitor.md](../mcp-geomonitor.md)); Fase 2 pendente. Motivacao: operar o GeoMonitor pelo Claude Code sem SSH, `docker exec`, copia de pasta para dentro do container distroless e jobs que morrem quando a sessao cai. Relacionado: [erosao-acessos-geodados.md](erosao-acessos-geodados.md).

## Problema

Hoje cada consulta ou recalculo do meio fisico passa por:

- SSH na VM;
- `docker compose exec postgres psql`, com aspas que quebram;
- copia de `backend/` para `/app/.job_X` (o container e distroless, e o ESM ignora `NODE_PATH`);
- `nohup`;
- espera por arquivo de log.

Problemas que isso causou nas ultimas semanas:

- scripts com fim de linha do Windows;
- `statement_timeout` estourando;
- avisos perdidos quando a sessao caiu;
- risco de deploy derrubar o job no meio, que ja aconteceu uma vez e tirou o site do ar por alguns minutos.

## Decisoes de arquitetura

- **Onde**: dentro da propria API, rota `POST /api/mcp` (transporte Streamable HTTP do protocolo MCP). O Caddy ja encaminha `/api/*`. Nao precisa de container novo. Reaproveita repositories, utils e scripts.
- **SDK**: `@modelcontextprotocol/sdk` 1.32.2 (oficial, build CommonJS, compativel com Zod 4 e Express 5; ver Decisoes tomadas).
- **Sem estado entre chamadas** (modo stateless do transporte). Cada requisicao cria o servidor e o transporte, como no exemplo oficial com Express. Isso evita sessao presa entre deploys.
- **Acesso**: so pela tailnet (como o resto do GeoMonitor), mais `Authorization: Bearer <MCP_API_TOKEN>`.
  - Token proprio, separado do `WORKER_API_TOKEN`, com comparacao timing-safe como a do worker.
  - Sem o token, a rota responde 401.
  - O token fica no `.env` da VM e nos secrets do deploy.
- **Cliente**: Claude Code no PC do usuario:

  ```
  claude mcp add --transport http geomonitor https://geo.lima.rio.br/api/mcp --header "Authorization: Bearer ..."
  ```

  O app do Claude no navegador ou no celular NAO alcanca a tailnet. Expor publicamente (Cloudflare Tunnel + OAuth) fica fora deste plano.
- **Auditoria**: toda chamada de ferramenta vira uma linha em `mcp_audit`, com ferramenta, argumentos, duracao, ok/erro e quantidade de linhas. Sem dados sensiveis.
- **Contrato**: secao nova em `docs/api-backend.md` (a rota) e documento `docs/mcp-geomonitor.md` com as ferramentas, argumentos e exemplos.

## Ferramentas

Nomes em portugues, prefixo `gm_`. Toda ferramenta tem schema de entrada fechado: nada de SQL livre fora da ferramenta 4 da Fase 2.

### Fase 1 - leitura

| Ferramenta | Entrada | Devolve |
|---|---|---|
| `gm_empreendimento` | `id` | Nome, tensao, extensao e torres (total, com meio fisico, com RUSLE), alem de vistorias, erosoes e acessos. |
| `gm_torre` | `empreendimento`, `torre` | Coordenada e meio fisico completo (relevo, uso MapBiomas e WorldCover, solo, K, RUSLE e fatores, drenagem e solapamento, ANADEM, LS por fluxo), com fotos, erosoes e vistorias que citam a torre. |
| `gm_ponto` | `latitude`, `longitude`, `raioM` (opcional) | O mesmo diagnostico para um ponto que nao e torre (ex.: PE-24). Solo e K vem das tabelas recortadas, drenagem e solapamento da BHO. Relevo e cobertura sao lidos na hora (HTTP Range, `computePointEnvironment`). Inclui a torre mais proxima e avisa se o ponto esta fora da area coberta. |
| `gm_torres_criticas` | `empreendimento` (opcional), `indicador` (rusle ou solapamento), `classe`, `limite` | Ranking de torres por indicador, que e a base do ranking da Fase 6 no Dashboard. |
| `gm_validacao_rusle` | - | A mesma saida do `scripts/validateRusle.js`: AUC geral e por empreendimento, por fator e taxa por classe. |
| `gm_pendencias_cadastro` | - | Empreendimentos com menos da metade das torres declaradas, torres sem meio fisico e numeros de torre repetidos. |
| `gm_erosoes` | `empreendimento` (opcional), `tipo`, `status` | Erosoes cadastradas com torre, criticidade e coordenada. |

### Fase 2 - jobs e consulta livre somente leitura

| Ferramenta | Entrada | Devolve |
|---|---|---|
| `gm_job_iniciar` | `script` (lista fechada), `args` (validados por script), `aplicar` (padrao false) | Id do job. Por padrao roda em dry-run, e gravar exige `aplicar: true` explicito. |
| `gm_job_status` | `id` | Estado (na fila, rodando, ok, erro, interrompido), progresso, ultimas linhas do log e codigo de saida. |
| `gm_jobs` | `limite` | Jobs recentes. |
| `gm_sql_leitura` | `sql`, `limite` | Consulta ad hoc em transacao `READ ONLY` com `statement_timeout`. Reaproveita a logica de `routes/adminSqlExecutor.js` e corta o resultado em N linhas. |

Scripts liberados no `gm_job_iniciar`:

- meio fisico: `computeTowerEnvironment`, `computeTowerSoilErosion`, `computeTowerDrainage`, `computeTowerFlowLs`;
- importadores: `importMapbiomasTowers`, `importAnademTowers`, recebendo o CSV pelo proprio MCP, com tamanho limitado;
- OSM: `loadOsmRoads`;
- validacao: `validateRusle`.

**Como os jobs rodam**:

- Processo filho (`child_process.fork` com `process.execPath`) dentro do container da API, com o codigo que ja esta la. Acaba a copia para `/app/.job_X`.
- Tabela `mcp_jobs` (migracao `0037`), que guarda o estado e as ultimas linhas do log.
- Um job por script de cada vez, com no maximo 2 jobs simultaneos.
- `statement_timeout` dos scripts configurado por job. Resolve o estouro que aconteceu na RUSLE.
- **Deploy**: o container reinicia e os filhos morrem. No boot, a API marca como `interrompido` os jobs que estavam rodando. Como os scripts ja retomam do ponto em que pararam, e so iniciar de novo.
- O deploy nao espera os jobs (decisao de 2026-12-03).

### Fase 3 - opcional

- Notificacao de fim de job (Web Push/ntfy ou e-mail), para nao depender da sessao aberta.
- Exposicao publica com OAuth, para usar pelo app do Claude. Exige decisao de seguranca separada.

## Seguranca

- **Leitura**: so dados do GeoMonitor, sem credenciais. Nao devolve `auth_credentials`, `refresh_tokens` nem tokens. O `gm_sql_leitura` bloqueia essas tabelas por nome, alem de rodar em transacao somente leitura.
- **Escrita**: so pelos scripts da lista fechada, em dry-run por padrao e com auditoria.
- **Limite de uso**: limite proprio na rota (ex.: 60 chamadas/min), alem do limitador geral da API.
- **Token**: revogavel trocando o `.env`. Se vazar, o acesso continua restrito a tailnet.

## Testes

- **Unitarios** (Jest): cada handler de ferramenta como funcao pura sobre repositories mockados; validacao de argumentos; lista fechada de scripts.
- **Integracao** (supertest):
  - `POST /api/mcp` sem token responde 401;
  - com token, `initialize`, `tools/list` e uma chamada de `gm_empreendimento`;
  - caso novo em `routesProtected.test.js`.
- **Jobs**: script falso que imprime e sai, cobrindo estados, log truncado e o boot marcando `interrompido`.

## Entregas

1. **Fase 1** (um PR):
   - SDK;
   - rota `/api/mcp`;
   - auth por token;
   - migracao `0037` (`mcp_audit`);
   - as 7 ferramentas de leitura;
   - testes;
   - docs (`api-backend.md`, `backend/CLAUDE.md`, `docs/mcp-geomonitor.md`).
2. **Configuracao** (feita pelo usuario): gerar o `MCP_API_TOKEN`, colocar no `.env` da VM e nos secrets, e rodar `claude mcp add` no PC.
3. **Fase 2** (outro PR):
   - `mcp_jobs` (migracao `0038`);
   - runner de jobs;
   - `gm_job_*`;
   - `gm_sql_leitura`.

## Decisoes tomadas (2026-12-03)

- **SDK**: `@modelcontextprotocol/sdk` 1.32.2. Aceita Zod `^3.25 || ^4.0` e usa Express `^5.2.1` (as mesmas versoes do backend), com build CommonJS via `require`. As ferramentas sao declaradas com Zod normalmente.
- **Deploy x job**: o deploy segue normal. Jobs que estavam rodando sao marcados como `interrompido` no boot da API e podem ser iniciados de novo (os scripts retomam). O workflow de deploy nao muda.
- **Acesso**: token unico de administrador (`MCP_API_TOKEN`), usado so pelo dono no Claude Code. Sem perfis nem login JWT no MCP: a seguranca vem da tailnet, do token, da auditoria e do dry-run padrao nos jobs. Se um dia outra pessoa ou outro agente for usar, revisar (token so de leitura ou login do app).
