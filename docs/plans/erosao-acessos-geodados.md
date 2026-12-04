# Plano: fichas de erosao, acessos, geodados e risco

> Criado em 2026-11-27. Origem: revisao da ficha `ERS-1795822284739` (ARAPCA T104, ravina no acesso) e do KMZ de acessos das linhas de Pocos de Caldas (STPCA, exportado do MAPS.ME).

Cada fase vira um PR proprio, com teste e atualizacao de [../api-backend.md](../api-backend.md) quando houver rota nova. Mudancas de metodologia entram como **V3.1** em [../metodologia-criticidade-v3.md](../metodologia-criticidade-v3.md), valendo so para cadastros e edicoes novas.

## Fase 0 — Correcoes imediatas

1. **Legendas da ARAPCA T104**: aplicar as legendas revisadas na ficha `ERS-1795822284739` e nas fotos do workspace `RW-1795811069623`.
2. **Data do historico de criticidade**: o historico usa a data do save quando o payload nao traz data de vistoria (a ARAPCA saiu com 27/11 em vez de 13/11). Passar a usar a data da vistoria vinculada (dia em que a torre foi vistoriada, senao inicio da vistoria) e corrigir o registro afetado.
3. **Mapa do formulario de erosao** (`ErosionFormModal`):
   - o `key` do `MapContainer` dependia do ponto, entao cada clique ou digito recriava o mapa e perdia o zoom; o mapa passa a ser estavel e so recentraliza quando muda a torre/projeto ou quando o ponto sai da tela;
   - camadas Satelite (Esri), Relevo (OpenTopoMap) e OSM, com zoom ate 19;
   - marcador do GPS da foto sempre visivel, mesmo quando coincide com o ponto da erosao.

Rotulos e faixas de medida em escala de via ficam na Fase 2 (dependem da V3.1).

**Status (2026-11-27)**:

- Legendas aplicadas direto no banco (payload + coluna `caption` das fotos e `fotosPrincipais` da erosao); backup em `~/arapca_captions_backup_20261127.tsv` na VM.
- Historico: `resolveInspectionDateForTower` (shared) + busca da vistoria no save. Registro da ARAPCA corrigido para 13/11. Restam **229 entradas em 40 erosoes** com a data do save fora do periodo da vistoria (inclui recalculos em lote) — corrigir ou nao fica para decisao.
- Mapa: `ErosionMapViewport` (viewport estavel, pan com debounce, `invalidateSize` + `setView({ reset: true })` quando a etapa oculta fica visivel — antes o mapa abria descentralizado e com os rotulos das torres por cima do ponto). Satelite Esri com zoom nativo ate 18 (em z19 a regiao nao tem imagem).
- Achado lateral: no `nginx.conf` do frontend, o `add_header` dentro de `location = /index.html` descarta os headers do nivel `server`, entao o CSP e demais headers de seguranca nao chegam na pagina. O `img-src` ja inclui os hosts de tiles (OpenTopoMap, Esri) para quando isso for corrigido.

## Fase 1 — Geometrias via KML/KMZ/GPX

### 1a. Tracado da erosao (na ficha)

**Status (2026-11-27)**: feito em `feat/erosao-fase1a-geometria` — parser KML/KMZ/GPX (`src/features/erosions/utils/geometryFile.js`, testado com o KMZ do Google Earth da ARAPCA T104 e o KMZ de 1.294 linhas do MAPS.ME/STPCA), metricas (`geometryMetrics.js`), painel `ErosionGeometryImport` no passo Localizacao (escolha do elemento ordenada pela distancia a torre; botoes de sugestao: ponto do tracado mais perto da torre, centro do tracado, extensao afetada), desenho no mapa do formulario e do detalhe, validacao Zod. **Adiado**: coluna PostGIS gerada (vai junto com as tabelas geograficas da 1b), distancia a torre medida ate o tracado no backend, geometria no PDF da ficha e no KMZ exportado.

- Importar ponto, linha ou poligono (ex.: KMZ do trecho erodido da ARAPCA T104, linha de 184 m).
- `geometria` (GeoJSON) + `geometriaOrigem` (arquivo, placemark) no payload; comprimento, area e perimetro derivados e sugeridos para a extensao afetada.
- Schema Zod aceita o campo (sem quebrar o `/simulate`, ver acoplamento save/simulate); coluna PostGIS gerada + GIST.
- Distancia a torre medida ate o tracado; botao "usar ponto do tracado".
- Geometria no PDF da ficha e no KMZ exportado.

### 1b. Tracado do acesso (no cadastro do empreendimento)

**Status (2026-11-27)**: base feita em `feat/erosao-fase1b-acessos` — migracao `0032` (`tower_accesses`, `osm_roads`, `osm_road_loads`), `scripts/loadOsmRoads.js` (Overpass em grade fixa so em volta das torres, com retentativa, espelho e retomada), previa/gravacao/edicao/remocao em `/api/projects/:id/accesses`, modal "Acessos" no card do empreendimento (importacao, revisao com filtros e alertas, mapa colorido, repintura por clique, substituir ou adicionar). Validado em banco de rascunho no homelab: carga de 21 ladrilhos (ARAPCA, CAMPCA, PCAABA, PCAIJU) = 96.005 vias em ~30 min (Overpass lento); previa do KMZ STPCA (1.294 linhas, 2.195 km) em ~23 s, amostra de 20 m: 324 acessos de torre / 238 rotas-guia / 732 ignorados para PCAIJU; 125 torres com acesso, trecho de acesso mediano 376 m. **Pendente**: carregar o OSM em producao apos o deploy (migracao + `node scripts/loadOsmRoads.js --all --apply`), mostrar o acesso da torre no mapa da ficha de erosao, KMZ colorido para o celular, tracado estimado pelas fotos de acesso.

- **Entradas**, todas para a tabela `tower_accesses`:
  - arquivo com varios acessos (ex.: KMZ STPCA: 1.294 linhas, 2.195 km);
  - arquivo com um acesso, pela ficha ou pela torre;
  - trilha gravada na visita (KMZ do MAPS.ME com `LineString` ou `gx:Track`; favoritos no caminho viram candidatos a erosao/observacao);
  - sem trilha: tracado estimado pelas fotos de acesso do workspace (marcado como estimado).
- Parser aceita o namespace antigo `earth.google.com/kml/2.2` e o `ExtendedData` do MAPS.ME.
- **Ligacao com a torre pela geometria** (ponta da linha mais proxima da torre); os nomes do MAPS.ME ("Acessos DOPD.O", "Caminho sem titulo", "Route") nao servem.
- **Classificacao por trecho, sem cortar a linha**: cada trecho e pintado como
  - **asfalto** (via publica pavimentada no OSM),
  - **estrada de terra** (via publica nao pavimentada no OSM),
  - **acesso** (fora de qualquer via publica do OSM).

  No STPCA: 564 km de asfalto, 918 km de terra, 713 km de acesso; mediana de 2 trechos por linha. Sem tag `surface`, o tipo vem do tipo de via (rodovias/ruas = asfalto; `unclassified` = terra) e fica marcado como inferido.
- Linhas sem ponta em torre do empreendimento (rotas longas, "Route") viram **rota-guia**: camada do empreendimento, sem virar acesso de torre. Linhas longe de qualquer torre podem ser ignoradas.
- **Tela de revisao antes de gravar**: mapa, torre sugerida, trechos coloridos repintaveis com um clique (correcao manual persiste mesmo apos atualizar o OSM), aceite em lote das linhas sem duvida.
- Tracado novo para torre que ja tem acesso: substitui ou vira outro acesso.
- **Extrato do OSM** (vias publicas do Sudeste) no PostGIS, atualizado periodicamente; lista configuravel de classes publicas; credito ODbL ("© OpenStreetMap contributors").
- Usos: mapa da ficha, encaixe da erosao no tracado (terra/acesso; asfalto fica de fora), pre-preenchimento de "A torre tem outro acesso?", planejador de rota.
- **Exportar KMZ colorido** (asfalto/terra/acesso) para abrir no MAPS.ME ou Google Earth em campo.
- Renumeracao de torres: acessos entram na mesma rotina de remapeamento de fotos e erosoes.

## Fase 2 — Ficha orientada a trafegabilidade (V3.1)

**Status (2026-11-27)**: feito em `feat/erosao-fase2-trafegabilidade` (empilhada sobre a 1b) — engine V3.1 em `backend/utils/criticality.js` (escala de via, profundidade inferida, pisos C3/C4, +1 sulco longitudinal, alertas, `metodologia_versao`), bloco "Condicao de trafego" e "Foi possivel medir a erosao?" na ficha, faixas em cm, largura da plataforma/largura livre com sugestao de obstrucao, orientacao do sulco, "A torre tem outro acesso?" sugerido pelo cadastro de acessos, acesso da torre desenhado no mapa da ficha, distancia em acesso = ate a borda da via (sem trocar pela distancia a torre). Documentado na secao 6.1 da metodologia. **Pendente**: posicao em relacao a fundacao, causa/origem da agua, papel das fotos, alertas de consistencia de extensao vs GPS das fotos; os campos novos usam os primitivos (rotulo em caixa alta) e os antigos ainda nao — unificar na Fase 9.

**Bloco 1, logo apos local e torre — condicao de trafego** (responde-se mesmo sem trena):

1. "A caminhonete passa?": passa / passa com dificuldade / nao passa.
2. "Da para desviar no local?" e "A torre tem outro acesso?" (pre-preenchida pelos acessos cadastrados).
3. "Foi possivel medir a erosao?": Sim, com trena / So no olho (estimativa) / Nao foi possivel medir.

**Bloco 2 — medidas** (opcionais quando o bloco 1 esta respondido), em escala de via quando o local e acesso:

- Profundidade: P1 <= 10 cm / P2 10-25 cm / P3 25-50 cm / P4 > 50 cm (vao livre de caminhonete ~20-25 cm).
- Largura da plataforma e largura comprometida; largura livre < 3,0 m sugere obstrucao total, 3,0-3,5 m parcial.
- Distancia a borda (talude): E4 < 1 m / E3 1-3 m / E2 3-5 m / E1 > 5 m. Leito continua E4 automatico.
- Orientacao do sulco: longitudinal (trilha de roda) ou transversal (degrau).
- Extensao vinda do KMZ ou do encaixe no acesso.

**Criticidade**:

- Sem medida, P e inferida da resposta de trafego (nao passa = P4, com dificuldade = P3, passa = P1), marcada como inferida.
- Piso C3 quando a caminhonete nao passa; piso C4 quando nao passa, sem desvio e sem outro acesso.
- Aviso quando resposta e medida se contradizem.

**Outros campos**: posicao em relacao a fundacao, causa/origem da agua, drenagem, papel de cada foto (geral, detalhe, escala, montante, jusante) com legenda montada a partir dele, alertas de consistencia (profundidade vazia em estagio avancado, extensao incompativel com o GPS das fotos, datas).

## Fase 3 — Bases ambientais publicas

| Tema | Base | Resolucao |
|---|---|---|
| Relevo | ANADEM (UFRGS/ANA); TOPODATA (INPE) como alternativa | 30 m |
| Solo (classe) | IBGE BDiA Pedologia | 1:250.000 |
| Solo (textura) | MapBiomas Solo, colecao 3 (textura em beta) | 30 m |
| Erodibilidade (K) | Embrapa, Mapa de Erodibilidade dos Solos do Brasil; UFMS/JRC 250 m | 1:500.000 |
| Erosividade (R) | REDB-BR (Zenodo) | raster |
| Uso e cobertura | MapBiomas Colecao (anual) | 30 m |
| Drenagem | ANA BHO | vetor |

Recorte na area dos lotes (bbox dos empreendimentos + 5 km). Rasters em COG no MinIO (`geodata/`), vetores no PostGIS (`geo_ref`), tabela `geodata_sources` com versao, licenca e data. Script de ingestao em `worker/tools/`.

**Status (2026-11-27)**: decidido **leitura direta** (so os blocos necessarios, por HTTP Range, biblioteca `geotiff` dentro do container da API, sem container novo). Em uso: Copernicus DEM GLO-30 (relevo, AWS Open Data) e ESA WorldCover 10 m 2021 (cobertura, AWS Open Data). **MapBiomas**: o download direto de GeoTIFF esta suspenso pelo proprio MapBiomas (os links respondem 403); so ha acesso pelo Google Earth Engine (toolkit `users/mapbiomas/user-toolkit:mapbiomas-user-toolkit-lulc.js`, Colecao 11), que exige conta GEE — conta gratuita e so para uso nao comercial, verificar antes. Feito (2026-11-28): em vez de recortes raster, uma tarefa unica no Earth Engine calcula o histograma MapBiomas C11 num raio de 50 m de cada torre (script `exportar_mapbiomas_geomonitor.js`, asset do catalogo `projects/mapbiomas-public/assets/brazil/lulc/v1`) e exporta CSV; `scripts/importMapbiomasTowers.js` grava em `tower_environment` como fonte principal dos usos sugeridos (WorldCover de reserva). 22.752 torres importadas (ano 2024); MapBiomas e WorldCover concordam em 55% das torres. Cuidado de custo: nao exportar o Brasil inteiro pelo toolkit (tarefas de horas, centenas de EECU-horas). IBGE Pedologia, Embrapa (K) e REDB-BR (R) entraram na Fase 6. **ANADEM** (2026-11-28): script `exportar_anadem_geomonitor.js` no Earth Engine (asset `projects/et-brasil/assets/anadem/v1`) calcula declividade media/maxima e elevacao num raio de 50 m de cada torre, junto com o Copernicus pelo mesmo metodo para comparar; `scripts/importAnademTowers.js` grava em `payload.anadem` (os campos de topo do Copernicus ficam). 22.752 torres; o ANADEM da em media 0,85 grau a menos (mediana 0,4), por tirar o topo da vegetacao. Fica so como referencia (a ficha mostra os dois valores): na validacao da Fase 6 o ANADEM separou pior as torres com erosao, entao a RUSLE e a sugestao da ficha seguem no Copernicus. **Drenagem da ANA** (2026-11-28): Trechos de Drenagem da BHO 6 (`geoft_bho_trecho_drenagem.gpkg`, 4 GB, SNIRH), baixados na VM e filtrados pelos 482 ladrilhos de carga do OSM (a imagem GDAL alpine-small nao tem GEOS, entao `-spat` por ladrilho em vez de `-clipsrc`; trechos repetidos saem pelo `cotrecho`); migracao `0036` (`ana_drenagem`, 623.651 trechos, 365 mil km, 350 MB). `scripts/computeTowerDrainage.js` grava `payload.drenagem` (distancia ao trecho mais proximo, classe de proximidade, Strahler, area a montante, nome, densidade em 500 m) nas 22.752 torres; a ficha mostra o curso d'agua mais proximo. Validacao nas 280 torres vistoriadas: proximidade AUC 0,51, densidade 0,57, Strahler 0,54 (dentro do empreendimento 0,50 / 0,49 / 0,54): sozinha a drenagem nao separa as torres com erosao, mas ajuda a ler trechos (na ARAPCA, depois da T250 as torres ficam mais perto da drenagem: mediana 316 m contra 394 m antes, e 198 m depois da T340). Candidata a variavel da Fase 7, nao a fator da RUSLE. **Risco de solapamento de margem** (erosao fluvial, fora da RUSLE; o usuario observa torres junto a cursos d'agua sofrendo com isso): `bankErosionRisk` em `utils/drainage.js`, gravado em `payload.drenagem.solapamento` e mostrado na ficha. Rio "de porte" = Strahler >= 3 ou area a montante >= 10 km2. Muito alta: rio de porte a menos de 50 m; alta: curso pequeno a menos de 50 m ou rio de porte a menos de 100 m; moderada: menos de 150 m; baixa: o resto. Indicativo (a BHO tem erro de posicao de dezenas de metros) e ainda sem validacao: a ficha nao tem o tipo de feicao "solapamento de margem" (decisao pendente, mexe na metodologia V3). Combinada com a RUSLE numa regressao logistica (validacao deixando um empreendimento de fora) tambem nao ajudou: AUC 0,61 so com a RUSLE contra 0,58 com RUSLE + drenagem (peso da proximidade ~0).

## Fase 4 — Atributos por torre e por acesso

**Status (2026-11-27)**: parte por torre feita em `feat/erosao-fase3-meio-fisico` — migracao `0033` (`tower_environment`), `scripts/computeTowerEnvironment.js` (raio 50 m, retomada), `GET /api/projects/:id/tower-environment`. ARAPCA (426 torres) calculada em ~3 min; carga de todas as 22.752 torres rodando em producao. Observacao: com relevo de 30 m a declividade e a do terreno em volta, nao a da parede da erosao (ARAPCA T104: 9,5 graus no DEM x 17,5 medidos em campo). Pendente: atributos ao longo dos acessos. Feito depois: solo/K/R (Fase 6) e a ilustracao do meio fisico (secao 4b).

- Tabela `tower_environment` (projeto + numero da torre + payload + fontes + data), calculada pelo worker num buffer de ~50 m da torre e ao longo dos trechos de terra/acesso: altitude, declividade media/maxima, orientacao, curvatura, LS, indice topografico de umidade, classe de solo, textura, K, R, uso atual e mudanca em 5 anos, distancia a drenagem, perfil de rampa do acesso.
- API `GET /projects/:id/tower-environment` e `POST` de recalculo.
- Aba "Meio fisico" no empreendimento.

### 4b. Ilustracao do meio fisico ao longo da linha

Pedido do usuario (dez/2026), depois da figura da erodibilidade da BFLCHP gerada fora do sistema: ver a mesma ilustracao de dentro do cadastro do empreendimento. E a vitrine das Fases 4 a 8: cada atributo, indice ou risco por torre que entra no plano aparece aqui.

**Status (2026-12-03)**: feito no PR #82 — botao "Meio fisico" no card do empreendimento (com KML), modal `ProjectEnvironmentModal`:

- Mapa com camadas Topografico e Satelite (Esri), linha colorida pelo indicador escolhido e erosoes cadastradas como marcadores.
- Perfil ao longo da linha (`EnvironmentProfileChart`, SVG): elevacao com os trechos de solo ao fundo, barras do indicador por torre, faixas de solo, RUSLE e solapamento, erosoes como linhas tracejadas.
- Indicadores: erodibilidade (K), RUSLE, solapamento de margem e declividade; legenda, cobertura dos dados e resumo por classe de solo (K mediano, declividade, % RUSLE alta, erosoes).
- Fase 7 (PR #83): indicador "Risco de erosao (modelo)", o padrao quando ha risco calculado, e a lista "Torres prioritarias para vistoria" com os motivos (clique centraliza o mapa). A linha deixa de ligar torres a mais de 3 km (torre "0A" da ARAPCA).

**Atualizacao (2026-12-04)**: recorte por trecho (de/ate torre, `RangeSlider` duplo) aplicado ao mapa, perfil, ranking e resumo por solo; exportacao da figura em PNG (2x, para relatorio) e SVG com titulo, trecho, indicador, legenda e fontes (`utils/environmentFigure.js`). Depois: indicador "Risco dinamico (chuva)" (Fase 8), com a data da chuva no rodape da figura. **Pendente**: PDF (o PNG ja atende o relatorio).

## Fase 5 — Sugestoes na ficha e seletor de torre

**Status (2026-11-28)**: feito em `feat/erosao-fase5-sugestoes` — a ficha busca `GET /api/projects/:id/tower-environment` e, para a torre escolhida, sugere usos do solo (MapBiomas C11, fonte e raio indicados; soma aos ja marcados) e a declividade do terreno em volta (com aviso de que o relevo de 30 m nao mede a parede da erosao); ao marcar o ponto, sugere a torre mais proxima quando difere da escolhida. Tudo so com clique. **Pendente**: classe de solo (IBGE/Embrapa ainda nao carregados), declividade no ponto exato da erosao (endpoint de amostragem pontual), camadas de declividade/solo/uso no mapa.

- Clique no mapa sugere a torre mais proxima; camadas de declividade, solo e uso.
- Cartao de sugestoes ao escolher a torre; a ficha guarda a origem de cada valor (base publica ou campo).
- Declividade do ponto exato consultada no terreno (endpoint no worker).
- Correspondencia classe IBGE -> tipo de solo da ficha (Neossolo Quartzarenico = arenoso; Argissolo com alerta de mudanca textural abrupta).

## Fase 6 — Suscetibilidade (RUSLE)

**Status (2026-11-28)**: primeira versao em `feat/erosao-fase6-suscetibilidade`. Solo: IBGE Pedologia 1:250.000 versao 2026 (migracao `0034`, `ibge_pedologia`, 3.924 poligonos recortados na area das torres; carga via `ogr2ogr -f PGDump` na imagem GDAL, sem credencial, + `psql` no container do banco). R: REDB-BR (`backend/geodata/REDBBR_Rfactor.tif`, CC BY 4.0, grade de 0,16 grau). `scripts/computeTowerSoilErosion.js` grava `payload.solo` (classe IBGE + tipo de solo sugerido) e `payload.rusle` (indice e classe) por torre. **K**: mapa de erodibilidade dos solos do Brasil da Embrapa Solos (2024, CC BY-NC; uso liberado porque o projeto e estudo pessoal, nao comercial), migracao `0035` (`embrapa_erodibilidade`, 3.952 unidades recortadas; K = 0 em agua/area urbana/rocha, onde cai no K provisorio por ordem de solo). **Provisorio**: C por classe MapBiomas, rampa fixa de 50 m (LS sem rede de drenagem). Resultado: tipo de solo para 22.052 torres; RUSLE para 21.713 (baixa 4.957, moderada 5.132, alta 5.814, muito alta 5.810). A ficha mostra o tipo de solo sugerido (com botao) e a classe RUSLE da torre. Com o K da Embrapa: baixa 8.507, moderada 3.991, alta 5.262, muito alta 3.953. Ranking/mapa de todas as linhas no Dashboard: feito em 2026-12-04 (abaixo).

**Torres em area urbana (2026-11-28, decisao do usuario)**: cerca de 700 torres caem em poligonos que o IBGE (legenda "Area Urbana") e a Embrapa (classe "Area urbana", K = 0) deixam sem levantamento de solo, e por isso ficavam sem solo e sem RUSLE. Passam a ter RUSLE `classe = baixa`, `perdaSoloIndice = 0`, `urbano = true` (`utils/soilErosion.js`: `isUrbanSoilUnit`, `urbanRusle`); a ficha mostra "area urbana: considerada de baixa suscetibilidade". Corpos d'agua seguem sem indice.

**Validacao (2026-11-28)**, `scripts/validateRusle.js` (so leitura, rodar de novo quando entrarem vistorias): torre com erosao = marcada `temErosao` em alguma vistoria (`detalhesDias[].torresDetalhadas`) ou com erosao cadastrada; sem erosao = vistoriada sem marcacao. 280 torres com indice (52 com erosao, concentradas em SIMRLE, BFLCHP e ANGZOE).

| Medida | AUC geral | AUC dentro do empreendimento |
|---|---|---|
| Indice RUSLE (Copernicus) | 0,70 (IC95% 0,61-0,77) | 0,58 |
| Indice RUSLE com declividade ANADEM | 0,67 (IC95% 0,58-0,74) | 0,53 |
| Declividade Copernicus / ANADEM sozinhas | 0,70 / 0,67 | 0,55 / 0,47 |
| C, K, R sozinhos | 0,53 / 0,53 / 0,50 | 0,57 / 0,54 / 0,44 |

Taxa de erosao por classe (Copernicus): baixa 7%, moderada 14%, alta 14%, muito alta 31%. Leitura: o indice separa de forma moderada e quase todo o sinal vem do relevo; boa parte do acerto e entre regioes (dentro do empreendimento cai para 0,58). O ANADEM perdeu para o Copernicus em 99% das reamostragens pareadas (diferenca media -0,03); hipotese: o modelo de superficie registra cortes, aterros e vocorocas com vegetacao perto da torre, que o ANADEM suaviza. Amostra pequena: tratar como indicio e revalidar com mais vistorias. Decisao: RUSLE com declividade do Copernicus.

**LS pelo escoamento real (2026-11-28)**: `utils/flowLs.js` + `scripts/computeTowerFlowLs.js`. Janela de 600 m do Copernicus em volta da torre (HTTP Range), preenchimento de depressoes (priority-flood), fluxo acumulado multiplo (Freeman, p = 1,1), L de Desmet & Govers (1996) com S e m de McCool (1987), rampa equivalente limitada a 300 m; media no raio de 50 m. Grava `payload.lsFluxo`; a RUSLE so usa com `computeTowerSoilErosion --ls=fluxo`. Validacao nas mesmas 280 torres:

| LS | AUC geral | AUC dentro do empreendimento |
|---|---|---|
| Rampa fixa de 50 m (atual) | 0,70 | 0,58 |
| Fluxo, rampa ate 100 / 300 / 1.000 m | 0,68 / 0,67 / 0,67 | 0,60 / 0,60 / 0,60 |
| Fluxo, maximo no raio (rampa ate 300 m) | 0,68 | 0,62 |
| Fluxo, janela de 1.200 m | 0,67 | 0,60 |

Nenhuma variante melhorou a AUC geral (diferencas de -0,01 a -0,03, IC95% cruzando zero); dentro do empreendimento ganham 0,02 a 0,04, tambem dentro do ruido. A rampa equivalente no entorno das torres tem mediana de 41 m (p90 173 m), perto dos 50 m fixos, o que explica a pouca diferenca: torres ficam em topo ou meia encosta. Decisao: manter a rampa fixa de 50 m por padrao; o LS por fluxo fica pronto (`--ls=fluxo`) para revalidar quando houver mais vistorias, e calculado so nas torres vistoriadas.

- A = R . K . LS . C . P por torre, por vao e por acesso (C pelo uso MapBiomas; P = 1 de inicio).
- Ranking e mapa de calor ao lado da criticidade V3, sem substitui-la.
- Validacao contra as erosoes cadastradas (AUC).

Ranking e mapa por linha: atendidos pela ilustracao do meio fisico (secao 4b), que colore a linha e o perfil por indicador.

**Visao de todas as linhas no Dashboard (2026-12-04)**: feito em `feat/dashboard-risco-linhas`, depende da Fase 7 (usa `tower_risk`, que ja e comparavel entre linhas por ser um modelo unico; o indice RUSLE e relativo e nao serviria para comparar). `GET /api/tower-risk/overview` (`towerRiskRepository.overview`: tres consultas, por empreendimento, torres de maior probabilidade e pontos compactos) e o card "Risco de erosao por linha (modelo)" no Dashboard (`LineRiskOverview`): ranking das linhas pela fracao de torres em risco alto ou muito alto, com media, maximo, erosoes cadastradas e barra por classe; mapa de todas as torres coloridas pela classe, desenhado em canvas (~20 mil pontos medidos sem travar), risco alto por cima; clicar numa linha filtra o mapa e a lista; tabela das torres de maior risco com os dois motivos principais. Sem risco calculado o card mostra estado vazio; erro na rota esconde o card. Aparece em producao depois da migracao `0038` e do `trainTowerRisk.js --apply`.

## Fase 7 — Modelo estatistico

- Base de treino: torre x vistoria, rotulo com/sem erosao vindo das vistorias (excluir recalculos em lote, ~44% do historico de criticidade).
- Regressao logistica e random forest com validacao cruzada por linha; saida em `tower_risk` (probabilidade + importancia dos fatores).
- Comeca quando houver algumas centenas de torres vistoriadas.

**Status (2026-12-03)**: feito em `feat/erosao-fase7-modelo-estatistico`. Base: uma linha por torre vistoriada ou com erosao cadastrada (as features do meio fisico sao fixas por torre, entao torre x vistoria nao acrescenta informacao), rotulo = `temErosao` em alguma vistoria ou erosao cadastrada; 326 torres, 283 com RUSLE, 52 com erosao, 21 empreendimentos (as com erosao concentradas em SIMRLE, BFLCHP, ANGZOE e IABIVP3). Exploracao (scikit-learn, validacao deixando um empreendimento de fora + bootstrap por empreendimento):

| Modelo | AUC geral | AUC dentro do empreendimento |
|---|---|---|
| Indice RUSLE puro (sem ajuste) | 0,71 | 0,58 |
| Logistica so com o indice RUSLE | 0,63 | 0,59 |
| Logistica com todos os atributos (sem elevacao) | 0,63 | 0,56 |
| Logistica com todos os atributos + elevacao | 0,69 | 0,63 |
| Random forest (fatores) | 0,72 | 0,54 |

A elevacao so ganha porque identifica a regiao (torres baixas = poucas linhas com muita erosao, coeficiente negativo) e por isso ficou de fora. Nenhum modelo ganha da RUSLE com seguranca: no bootstrap por empreendimento o melhor (logistica completa) ganha em 58% das reamostragens, e o random forest perde dentro da linha. Coeficientes instaveis (Argissolo com sinal negativo) confirmam que falta base. Logistica pura x random forest: com esta base a logistica foi igual ou melhor e e explicavel, entao o random forest nao entrou no codigo.

Implementado: `utils/towerRisk.js` (logistica L2 por Newton, validacao deixando um empreendimento de fora, bootstrap com semente, regra de promocao, probabilidade, classe, percentil na linha e motivos), migracao `0038` (`risk_models`, `tower_risk`), `scripts/trainTowerRisk.js` (simula; `--apply` grava), `GET /api/projects/:id/tower-risk`, `gm_torres_criticas` com `indicador: risco` e, no modal "Meio fisico", o indicador de risco e a lista "Torres prioritarias para vistoria". **Regra de promocao**: o modelo completo so substitui o da RUSLE quando ganha dentro do empreendimento por 0,02 ou mais, nao perde mais de 0,01 no geral e ganha em 80% ou mais das reamostragens. Hoje fica a logistica so com a RUSLE (a probabilidade e o indice RUSLE calibrado: indice 5 = 9%, 50 = 23%, 200 = 38%). Classes: ate 10% baixa, 10-20% moderada, 20-30% alta, acima muito alta. Motivos: fatores da RUSLE bem acima da mediana do empreendimento (LS 1,5x, C 1,5x, K 1,3x, R 1,2x), erosao ja cadastrada e alerta de solapamento alto (fora do modelo, sem validacao). **Pendente**: rodar a migracao e o `--apply` em producao; treinar de novo a cada lote de vistorias (alvo: algumas centenas de torres com erosao em mais linhas); a RUSLE das 22.148 torres novas (espera o MapBiomas) libera o risco nelas.

## Fase 8 — Risco dinamico

- Chuva acumulada (Open-Meteo, ja integrado, ou CHIRPS) x suscetibilidade -> alerta de "vistoriar apos evento" no cronograma.
- Depois: solo exposto novo pelo NDVI do Sentinel-2.

**Status (2026-12-04)**: primeira versao em `feat/risco-dinamico-chuva` (depende das Fases 6 e 7). Em vez da suscetibilidade RUSLE (relativa por linha), cruza a chuva com a **classe de risco do modelo** (Fase 7), que ja e calibrada e comparavel entre linhas.

- **Chuva**: Open-Meteo (best match, grade de ~2 a 11 km), 7 dias observados + hoje + 3 de previsao, por celula de 0,25 grau que contem torres com risco (~470 celulas para as 22.752 torres; carga medida no Postgres do lab). Uma requisicao por lote de 100 celulas (o Open-Meteo aceita lista de coordenadas; 100 pontos em ~0,7 s). Tabela `rain_cells` (migracao `0039`), so o retrato recente, sem historico.
- **Sem cron** (o homelab nao tem): atualizacao preguicosa na leitura (`utils/rainRefresh.js`): sem retrato espera a primeira busca; retrato com mais de 6 h atualiza em segundo plano, uma busca por vez; falha espera 15 min. Pior caso ~1.900 chamadas/dia, abaixo do limite gratuito de 10 mil.
- **Regra** (`utils/rainEvents.js`, limiares PROVISORIOS): evento forte = 50 mm em 1 dia ou 80 mm em 3 dias seguidos; moderado = 30 mm ou 50 mm (referencias: avisos do INMET e limiares de 72 h de escorregamentos na Serra do Mar). Matriz: risco muito alto + evento moderado ou forte = **vistoriar**; alto + forte = vistoriar, alto + moderado = atencao; moderado + forte = atencao; baixo nunca alerta. A mesma regra sobre a previsao marca "evento previsto" (antecipar a equipe).
- **Saida**: `GET /api/tower-risk/rain-alerts` (todas as linhas ou uma, com `projectId`); painel "Vistoriar apos evento de chuva" no card de risco do Dashboard (contagem por nivel, linhas com a maior chuva em 3 dias e a data, torres com alerta; clicar na linha filtra junto com o mapa); indicador "Risco dinamico (chuva)" na ilustracao do meio fisico, com a data da chuva na figura exportada.
- **Pendente**: validar os limiares cruzando a data das vistorias com erosao nova contra a chuva do ERA5 (archive do Open-Meteo, ja usado na sugestao de clima da vistoria); levar o alerta ao cronograma de vistorias (hoje fica no Dashboard); NDVI do Sentinel-2 para solo exposto novo.

## Fase 9 — Revisao e melhoria do frontend

Pedido do usuario (2026-11-27). Melhor momento: logo depois das Fases 1b e 2, que concentram a interface nova (painel de tracado, modal de acessos, ficha reordenada); pode ser repetida no fim das Fases 5 e 6.

- **Auditoria das telas novas e alteradas** contra [../ui/ui-audit-report.md](../ui/ui-audit-report.md) e `src/CLAUDE.md`: primitivos, tokens, `AppIcon`, toasts, acessibilidade (foco, `aria-*`, teclado nas listas selecionaveis).
- **Uso em campo**: formulario de erosao e modal de acessos no celular/tablet (layout em coluna, alvos de toque, mapa em tela cheia), leitura ao sol (contraste), conexao fraca.
- **Mapas**: padronizar camadas (satelite/relevo/OSM) e legenda num componente unico reutilizado no formulario, no detalhe da erosao e nos acessos; zoom pela roda do mouse dentro de modais rolaveis (hoje rolar a pagina por cima do mapa da zoom).
- **Desempenho**: listas grandes (KMZ com ~1.300 linhas, ~1.400 torres) com virtualizacao/paginacao; desenho no mapa em canvas; tempo de importacao e de previa medido.
- **Fluxos**: ordem das perguntas da ficha (bloco de trafegabilidade primeiro), mensagens de erro e estados vazios, desfazer em acoes destrutivas, consistencia de rotulos PT-BR.
- **Saida**: lista priorizada de ajustes com prints antes/depois, entrada no `ui-audit-report.md` e PRs pequenos por tela.

**Status (2026-12-04)**: auditoria feita (varredura das telas do plano contra `src/CLAUDE.md` + leitura dos mapas) e primeiro PR em `feat/frontend-revisao-mapas`. Lista priorizada:

| # | Item | Tela / arquivo | Situacao |
|---|---|---|---|
| 1 | Camadas de fundo diferentes em cada mapa (7 mapas, 4 provedores, nomes variando: "Mapa padrao", "Mapa (OSM)", so Topografico + Satelite...) | todos os mapas | **feito**: `components/map/MapBaseLayers` com catalogo unico (Satelite, Topografico, Relevo, Mapa OSM), camada padrao por tela |
| 2 | Rolar a pagina por cima do mapa dava zoom (formulario de erosao, acessos, meio fisico) | `ErosionFormModal`, `ProjectAccessesModal`, `ProjectEnvironmentModal` | **feito**: `components/map/CooperativeWheelZoom` (roda rola, Ctrl + roda aproxima, aviso sobre o mapa); tambem no Dashboard |
| 3 | Desenho no mapa em canvas para muitos pontos | Dashboard (risco de todas as linhas) | **feito** na Fase 6 (`RiskPointsLayer`); o mapa de calor de erosoes ainda usa um `CircleMarker` por erosao (centenas, aceitavel) |
| 4 | Ficha tecnica da erosao com 18 controles crus (`<select>`/`<input>` com classes copiadas) | `ErosionTechnicalFields.jsx` | pendente: trocar por `Select`/`Input`; e a tela de campo mais usada, PR proprio com os testes da ficha |
| 5 | `alert()` no planejador de rota | `RoutePlannerModal.jsx` (2) | pendente: trocar por `useToast` |
| 6 | Controles crus na revisao do KML (3) e na lista de erosoes (botao "Nova erosao", filtros) | `KmlReviewModal.jsx`, `ErosionsView.jsx` | pendente: `Button`/`Input`/`Checkbox` |
| 7 | Botao cru "Expandir mapa" no mapa de calor | `DashboardView.jsx` | pendente: `Button` outline sm |
| 8 | Uso em campo (celular/tablet, sol, conexao fraca) | ficha e acessos | pendente: precisa de teste em aparelho; o `RangeSlider` e as tabelas novas ja quebram em coluna abaixo de `xl` |
| 9 | Listas grandes (KMZ ~1.300 linhas, ~1.400 torres) | revisao do KML, acessos | pendente: medir antes de virtualizar |

Sem ocorrencias de hex em classes, import direto de `lucide-react` nem `window.confirm` nas telas do plano. A miniatura de localizacao da foto (`PhotoLocationMiniMap`) fica so com o OSM e sem seletor, de proposito.

## Decisoes em aberto

- Como servir rasters no mapa (tiles pre-gerados ou servidor de tiles tipo TiTiler).
- Termos de uso do basemap de satelite da Esri.
- Buffer de analise por torre (50 m?).
- Quem pode recalcular atributos (editor ou admin).
- Recalcular ou nao as fichas antigas na V3.1.

## Decisoes tomadas

- Ponto de corte/classificacao dos acessos pelo OSM (vias publicas), com cores asfalto/terra/acesso em vez de cortar.
- Pergunta de medicao: "Foi possivel medir a erosao?".
- Sugestoes vindas de bases publicas sao sempre sugestao, nunca preenchimento silencioso (mesma regra do GPS da foto).
