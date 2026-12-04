# MCP do GeoMonitor

Servidor [Model Context Protocol](https://modelcontextprotocol.io) embutido na API, em `POST /api/mcp`. Ele deixa o Claude Code consultar o GeoMonitor sem SSH nem `psql`. Plano e decisoes em [plans/mcp-geomonitor.md](plans/mcp-geomonitor.md); contrato da rota em [api-backend.md](api-backend.md#mcp-do-geomonitor-apimcp).

Fase 1 (atual): **so leitura**. Jobs (recalculos) e consulta SQL somente leitura ficam para a Fase 2.

## Configuracao

1. **Gerar o token**: `openssl rand -hex 32`.
2. **Na VM**: colocar o token em `/srv/geomonitor/deploy/homelab/.env` como `MCP_API_TOKEN=<token>` e recriar a API com `docker compose up -d api`. Sem a variavel, o MCP fica desligado e responde 503.
3. **No PC, no Claude Code**:

   ```
   claude mcp add --transport http geomonitor https://geo.lima.rio.br/api/mcp --header "Authorization: Bearer <token>"
   ```

   A URL so responde dentro da tailnet. O app do Claude no navegador ou no celular nao alcanca a tailnet.

   Se o comando `claude` nao estiver disponivel, a mesma configuracao vai direto em `~/.claude.json`, na chave `mcpServers.geomonitor`: `{ "type": "http", "url": ".../api/mcp", "headers": { "Authorization": "Bearer <token>" } }`.

### Chat do app Claude de desktop

O chat do app de desktop (Windows/Mac) so aceita servidores MCP locais, que conversam por stdin/stdout. A ponte `backend/mcp/stdioBridge.js` roda no PC, que esta na tailnet, e repassa cada mensagem para `/api/mcp` com o token. Ela usa so o SDK oficial, ja instalado em `backend/node_modules`; nao ha pacote de terceiros.

Configuracao em `claude_desktop_config.json`. Na versao da Microsoft Store o arquivo fica em `%LOCALAPPDATA%\Claude-Data\claude_<id>\claude_desktop_config.json`:

```json
"mcpServers": {
  "geomonitor": {
    "command": "C:\\Program Files\\nodejs\\node.exe",
    "args": ["C:\\caminho\\do\\repo\\backend\\mcp\\stdioBridge.js"],
    "env": { "GEOMONITOR_MCP_TOKEN": "<token>" }
  }
}
```

Depois de configurar, reinicie o app. Se a tailnet cair, a ferramenta responde com o erro "GeoMonitor inacessivel" em vez de travar. O claude.ai no navegador e o app do celular continuam sem acesso, porque os conectores deles sao chamados a partir dos servidores da Anthropic (ver Fase 3 do plano).

Seguranca:

- **Token unico de administrador.** Fica so no `.env` da VM e na configuracao local do Claude Code. Para revogar, troque o valor e recrie a API.
- **Limite de chamadas.** 60 por minuto.
- **Auditoria.** Toda chamada fica em `mcp_audit` (ferramenta, argumentos, ok/erro e duracao):

  ```sql
  SELECT tool, args, ok, error, duration_ms, created_at FROM mcp_audit ORDER BY id DESC LIMIT 20;
  ```

## Ferramentas

| Ferramenta | Entrada | O que devolve |
|---|---|---|
| `gm_empreendimento` | `id` (sigla) | Cadastro (nome, tensao, extensao, torres) e cobertura do meio fisico: com RUSLE, MapBiomas e drenagem. Inclui classes de RUSLE e de solapamento, vistorias, erosoes e acessos. |
| `gm_torre` | `empreendimento`, `torre` | Coordenada e meio fisico da torre (relevo, uso, solo/K, RUSLE e fatores, drenagem e solapamento, ANADEM, LS por fluxo). Inclui fotos, erosoes e vistorias que citam a torre, e se alguma vistoria marcou erosao nela. |
| `gm_ponto` | `latitude`, `longitude`, `lerRelevo` (padrao true) | Diagnostico de uma coordenada qualquer: solo IBGE e K Embrapa no ponto, drenagem mais proxima com risco de solapamento, fator R e declividade/cobertura lidas na hora (Copernicus e WorldCover, alguns segundos). Inclui LS e a torre mais proxima com a RUSLE dela. O fator C so existe para torres (MapBiomas). Avisa se o ponto esta fora da area coberta pelas bases recortadas. |
| `gm_torres_criticas` | `indicador` (`risco`, `rusle` ou `solapamento`), `empreendimento`, `classe`, `limite` | Ranking de torres. Por risco ordena pela probabilidade do modelo da Fase 7 (com percentil na linha e motivos); por RUSLE, pelo indice; por solapamento, pela classe e pela distancia ao curso d'agua. |
| `gm_validacao_rusle` | - | AUC geral e dentro do empreendimento de cada fator, e taxa de erosao por classe. E a mesma saida de `scripts/validateRusle.js`. |
| `gm_pendencias_cadastro` | - | Empreendimentos com menos da metade das torres declaradas, e torres sem meio fisico, sem MapBiomas ou sem RUSLE (por empreendimento). |
| `gm_erosoes` | `empreendimento`, `tipo`, `status`, `limite` | Erosoes cadastradas com torre, status, criticidade, tipos de feicao e coordenada. |

Todas devolvem JSON em texto. Um erro (ex.: torre inexistente) volta como resultado com `isError: true` e mensagem em portugues.

## Exemplos de pedido no Claude Code

- "Como esta a torre 404 da LBAPCA2?" chama `gm_torre`.
- "Diagnostique o ponto -21.4668, -46.7945 (PE-24)" chama `gm_ponto`.
- "Quais torres da ARAPCA tem maior risco de solapamento?" chama `gm_torres_criticas`.
- "Quais torres da ARAPCA devo vistoriar primeiro?" chama `gm_torres_criticas` com `indicador: risco`.
- "A RUSLE melhorou depois das ultimas vistorias?" chama `gm_validacao_rusle`.

## Desenvolvimento

- **Ferramentas** em `backend/mcp/tools.js`: handler puro com dependencias injetadas e schema Zod.
- **Servidor** em `backend/mcp/server.js`: registro, auditoria e formato MCP.
- **Rota** em `backend/routes/mcp.js`.
- **SQL** em `backend/repositories/mcpReadRepository.js`.
- **Guard** em `backend/utils/mcpAuth.js`.
- **Ponte do app de desktop** em `backend/mcp/stdioBridge.js`.
- **Testes**: `__tests__/mcpTools.test.js` (handlers), `__tests__/integration/mcpRoute.test.js` (token e protocolo) e `__tests__/mcpStdioBridge.test.js` (ponte).
