# Modulo de Relatorios (Workspaces, Compounds, Lixeira e Arquivo)

Este documento cobre o pipeline de producao de relatorios tecnicos no GeoMonitor: desde o upload de fotos e KMZ ate a geracao de DOCX versionado e imutavel. Para a API HTTP correspondente, ver [api-backend.md](api-backend.md).

## Visao geral

O modulo e estruturado em tres niveis:

1. **Workspace** ([`report_workspaces`](../backend/migrations/0002_reporting_scaffold.sql)) — unidade de trabalho de uma campanha de vistoria. Contem fotos, curadoria, import KMZ e textos. Tem um `project_id` obrigatorio e um `inspection_id` opcional (vinculo com uma vistoria especifica).
2. **Compound** ([`report_compounds`](../backend/migrations/0002_reporting_scaffold.sql)) — agrupamento de multiplos workspaces em um relatorio composto unico. Define ordem, textos compartilhados e template.
3. **Archive** ([`report_archives`](../backend/migrations/0010_report_archives.sql)) — entrega versionada e imutavel do compound, com hashes SHA256.

Em paralelo existem os **Dossies de Projeto** ([`project_dossiers`](../backend/migrations/0002_reporting_scaffold.sql)), que compilam licencas, erosoes e workspaces de um projeto em um documento para auditoria. O pipeline tecnico de execucao (fila, worker, templates) e compartilhado.

---

## Pipeline de uma entrega

```
Upload signed URL       KMZ process           Curadoria         Compound + template
  (media_assets)   →    (report_photos)   →   (tower_id,    →   (compose DOCX)
                                               caption,
                                               include_in_
                                               report)
                                                                        ↓
                                                              Archive imutavel
                                                              (report_archives, v1, v2, ...)
```

1. Usuario cria o workspace (`POST /api/report-workspaces`) e vira `owner`.
2. Upload do KMZ via signed URL (`POST /api/media/upload-url` → PUT no S3/Tigris → `POST /api/media/complete`).
3. Processamento do KMZ (`POST /api/report-workspaces/:id/kmz/process`): extrai fotos, faz parse do KML, infere `tower_id` por coordenadas (raio configuravel em `project_report_defaults`) e cria entradas em `report_photos`.
4. Curadoria manual: `PUT /api/report-workspaces/:id/photos/:photoId` ajusta `caption`, `tower_id`, `include_in_report`. O frontend persiste `drafts` locais em `localStorage` ate o usuario confirmar.
5. Composicao: `POST /api/report-compounds` agrega workspaces. `/generate` enfileira um `report_job` com kind `report_compound` consumido pelo worker.
6. Entrega: o DOCX gerado vira `media_asset` com `purpose = 'report_compound_output'`; a operacao de entrega registra um `report_archives.v{N}` apontando para esse asset e opcionalmente um `delivered_media_id` distinto (PDF assinado final).

---

## Ciclo de vida da foto

Tabela `report_photos` usa dois timestamps para modelar tres estados (definidos em [0011_photo_archive.sql](../backend/migrations/0011_photo_archive.sql)):

| Estado | `deleted_at` | `archived_at` |
|---|---|---|
| ativa | `NULL` | `NULL` |
| lixeira | `NOT NULL` | `NULL` |
| arquivada | qualquer | `NOT NULL` |

### Transicoes suportadas

```
    ativa  ──trash──▶  lixeira  ──archive──▶  arquivada
      ▲                    │                       │
      │                    ▼                       │
      └─────restore────────┘                       │
                                                   │
                       lixeira  ◀──unarchive───────┘
```

- **ativa → lixeira** — `POST .../photos/:photoId/trash`. Soft delete; a foto deixa de aparecer em listagens padrao e pode ser restaurada.
- **lixeira → ativa** — `POST .../photos/:photoId/restore`.
- **lixeira → arquivada** — `POST .../photos/:photoId/archive`. So aceita fotos atualmente na lixeira. O arquivo imutavel serve como registro historico.
- **arquivada → lixeira** — `POST .../photos/:photoId/unarchive-to-trash`. Nao existe transicao direta `arquivada → ativa` — o operador precisa devolver para a lixeira e restaurar.
- **Purga definitiva** — `DELETE .../photos/:photoId` remove a linha e o `media_asset` associado.

### Retencao e arquivamento em lote

A lixeira oferece dois caminhos de arquivamento em lote, ambos em [TrashExpandedModal.jsx](../src/features/reports/components/TrashExpandedModal.jsx):

- `POST /api/report-workspaces/:id/photos/archive-trash-older-than` recebe `{ olderThanDays: N }` e arquiva em lote todas as fotos com `deleted_at < NOW() - N days`. UI: botao "Arquivar antigas (N)" (banner amber), aparece quando ha fotos elegiveis. Limiar default `OLD_THRESHOLD_DAYS = 30`.
- `POST /api/report-workspaces/:id/photos/archive-all-trash` arquiva **todas** as fotos da lixeira agora, sem filtro de idade. UI: botao "Arquivar todas" no rodape da lixeira, ao lado de "Esvaziar lixeira". Reversivel individualmente via `POST .../photos/:photoId/unarchive-to-trash`.

---

## Lixeira (Trash)

Componente principal: [src/features/reports/components/TrashExpandedModal.jsx](../src/features/reports/components/TrashExpandedModal.jsx).

### Paginacao e agrupamento

- Constantes: `PAGE_SIZE = 24` (default), `PAGE_SIZE_OPTIONS = [12, 24, 48, 96]`.
- Agrupamento por torre: usa `groupPhotosByTower()` em `reportUtils.js`. Fotos sem `tower_id` ficam em um bucket `__none__`.
- Filtro por torre: dropdown no modal permite isolar uma torre e aplicar operacoes em lote.
- Restore/archive/empty selecionam por pagina visivel ou por torre filtrada.

### Endpoints relacionados

| Acao | Endpoint |
|---|---|
| Listar lixeira | `GET /api/report-workspaces/:id/photos/trash` |
| Restaurar foto | `POST .../photos/:photoId/restore` |
| Arquivar foto | `POST .../photos/:photoId/archive` |
| Arquivar em lote por idade | `POST .../photos/archive-trash-older-than` |
| Arquivar todas da lixeira agora | `POST .../photos/archive-all-trash` |
| Esvaziar lixeira | `DELETE .../photos/trash` |

---

## Arquivo imutavel de fotos

Fotos arquivadas (`archived_at IS NOT NULL`) sao somente leitura. O objetivo e preservar a evidencia historica de cada campanha mesmo apos limpezas da lixeira. Nao existe endpoint de edicao para fotos arquivadas. A unica transicao disponivel e o retorno para a lixeira (`unarchive-to-trash`), que permite entao restaurar ou purgar definitivamente.

---

## Arquivo imutavel de entregas (Compound Archives)

Tabela: [`report_archives`](../backend/migrations/0010_report_archives.sql). Cada entrega de um compound gera uma versao sequencial (`v1`, `v2`, ...) protegida por `UNIQUE (compound_id, version)`.

### Estrutura

| Coluna | Proposito |
|---|---|
| `generated_media_id` | DOCX gerado pelo sistema (snapshot do `output_docx_media_id` do compound) |
| `delivered_media_id` | Arquivo final efetivamente entregue (ex.: PDF assinado). Pode ser anexado depois via `attach-delivered` |
| `generated_sha256` / `delivered_sha256` | Hashes para verificacao de integridade |
| `snapshot_payload` | Copia defensiva do payload do compound no momento da entrega (mesmo que o compound seja alterado depois, a entrega preserva o estado) |
| `delivered_at`, `delivered_by` | Auditoria basica de quem entregou e quando |

A UI da arquivos esta em [src/features/reports/components/ArchivedDeliveriesPanel.jsx](../src/features/reports/components/ArchivedDeliveriesPanel.jsx).

### Endpoints

| Acao | Endpoint |
|---|---|
| Listar arquivos de um compound | `GET /api/report-archives?compoundId=...` |
| Baixar (variant `generated` ou `delivered`) | `GET /api/report-archives/:id/download` |
| Anexar arquivo entregue | `POST /api/report-archives/:id/attach-delivered` |

Upload do arquivo entregue usa o fluxo padrao: `POST /api/media/upload-url` → upload direto para o bucket → `POST /api/media/complete` → `attach-delivered` com o `mediaAssetId`. Componente UI: [DeliveryUploadModal.jsx](../src/features/reports/components/DeliveryUploadModal.jsx).

---

## Membros por workspace

Tabela: [`workspace_members`](../backend/migrations/0007_workspace_members.sql). Primary key composta `(workspace_id, user_id)`, role em `CHECK (role IN ('owner', 'editor', 'viewer'))`.

### Regras

- Usuarios Admin/Administrador/Gerente (perfil global) veem todos os workspaces independentemente desta tabela.
- Demais usuarios so leem/editam workspaces em que aparecem em `workspace_members`.
- Role local `owner` e `editor` permitem escrita; `viewer` e read-only.
- Nao e possivel remover o ultimo `owner` de um workspace — o endpoint rejeita a operacao.
- O criador do workspace e registrado automaticamente como `owner`.

### Endpoints e UI

| Acao | Endpoint | UI |
|---|---|---|
| Listar membros | `GET .../members` | [WorkspaceMembersModal.jsx](../src/features/reports/components/WorkspaceMembersModal.jsx) |
| Adicionar | `POST .../members` | idem |
| Remover | `DELETE .../members/:userId` | idem |

Middlewares de autorizacao: `requireWorkspaceRead` / `requireWorkspaceWrite` definidos em `backend/utils/workspaceAccess.js`.

**Compounds herdam a membership dos seus workspaces.** Como um compound agrega `workspaceIds`, as rotas de `/api/report-compounds` nao param no guard de role (`requireActiveUser`/`requireEditor`): tambem checam membership. Superuser global ve/altera tudo; caso contrario, **leitura** (GET, `preflight`) exige membership em pelo menos um workspace do compound (e `GET /` filtra a lista para os visiveis), e **escrita** (create, `PUT`, `add/remove-workspace`, `reorder`, `generate`, `deliver`, `trash`, `restore`, `DELETE`) exige papel `owner`/`editor` em **todos** os workspaces envolvidos. Implementado em [reportCompounds.js](../backend/routes/reportCompounds.js) (`ensureCompoundReadAccess`/`ensureCompoundWriteAccess`), reusando `isGlobalSuperuser`/`WRITE_ROLES` e `workspaceMemberRepository.listRolesForUser`/`listWorkspaceIdsByUser`. Ver a tabela de permissoes em [api-backend.md](api-backend.md#report-compounds-apireport-compounds).

---

## Workspaces como banco de fotos de erosao

As fotos principais de uma erosao (campo `fotosPrincipais` no `payload` de `erosions` — ver [api-backend.md](api-backend.md)) sao referencias `{ photoId, workspaceId, mediaAssetId }` apontando para linhas de `report_photos`. A curadoria e feita no modal de detalhe da erosao, que reutiliza toda a infra de workspace:

1. O modal lista fotos ativas de **todos** os workspaces cujo `project_id` coincide com o `projetoId` da erosao. Nao ha tabela nova — e agregacao client-side via [useErosionPhotoSources.js](../src/features/erosions/hooks/useErosionPhotoSources.js).
2. Se o projeto nao tem nenhum workspace com foto, o modal oferece [EnsureErosionWorkspaceModal.jsx](../src/features/erosions/components/EnsureErosionWorkspaceModal.jsx) — cria um workspace dedicado com `draftState.purpose = 'erosion_photos'` e leva o usuario ao `DeliveryUploadModal` usual.
3. O `purpose: 'erosion_photos'` e apenas uma etiqueta semantica dentro do `draftState`; nao altera `classification`, status ou filtros dos fluxos de relatorio. Um workspace criado por esse caminho continua funcional para qualquer uso.
4. Ate 6 fotos podem ser marcadas como "principais" via [ErosionPhotosPickerModal.jsx](../src/features/erosions/components/ErosionPhotosPickerModal.jsx). A selecao e persistida no `payload` da erosao (sem migracao; validada por Zod).
5. O PDF completo (`buildSingleErosionFichaPdfDocument`) embute essas 6 fotos em grid 2x3 (8 cm x 6 cm) no final da ficha. A **ficha simplificada nao muda** — nao contem imagens embutidas.

**Permissao**: acesso a uma foto depende de membership no workspace de origem (ver `workspace_members`). O backend ja adiciona o criador de um workspace como `owner` automaticamente, entao quem cria o "banco de fotos" tem acesso imediato; demais usuarios precisam ser convidados via `WorkspaceMembersModal`.

---

## Vinculo com vistoria (`inspection_id`)

Adicionado em [0009_workspace_inspection_link.sql](../backend/migrations/0009_workspace_inspection_link.sql).

Workspaces podem opcionalmente referenciar uma `inspection` especifica via `report_workspaces.inspection_id`. Isso permite distinguir campanhas re-entrantes no mesmo empreendimento (ex.: mesmo projeto vistoriado 3 vezes no ano gera 3 workspaces, um por vistoria).

- Nao ha FK fisica (a tabela `inspections` usa document-store JSONB). A integridade e validada no route handler ([backend/routes/reportWorkspaces.js](../backend/routes/reportWorkspaces.js), helper `inspectionExists`) antes de aceitar um `inspection_id` no payload: POST `/api/report-workspaces` (sempre), PUT `/api/report-workspaces/:id` e POST `/api/report-workspaces/:id/import` (quando o payload traz `inspectionId`) respondem **400 "Vistoria nao encontrada"** se o `inspection_id` nao-null nao corresponder a nenhuma vistoria. `inspection_id` `null`/ausente continua permitido.
- Workspaces antigos, criados antes desta migracao, ficam com `inspection_id = NULL`. A UI oferece um modal global para classificacao retroativa: [UnclassifiedWorkspacesModal.jsx](../src/features/reports/components/UnclassifiedWorkspacesModal.jsx).
- Esse modal **dispara globalmente**, independente do filtro ativo na aba de workspaces — garantindo que o usuario veja todos os pendentes de classificacao, nao apenas os do filtro atual.

---

## Feedback visual de curadoria por torre

Funcao: `computeTowerCurationStatus()` em [src/features/reports/utils/reportUtils.js](../src/features/reports/utils/reportUtils.js) (linha 258).

Retorna um mapa `{ [towerId]: boolean }` indicando se **todas** as fotos de uma torre foram curadas. Uma foto e considerada curada quando:

1. Tem `tower_id` definido
2. Tem `caption` nao-vazia
3. Tem `include_in_report = true`

A funcao aceita `drafts` (estado em memoria do formulario de curadoria) que sobrepoe o estado persistido — isso permite feedback imediato enquanto o usuario edita sem recarregar.

### UI

Em [WorkspacesTab.jsx](../src/features/reports/components/WorkspacesTab.jsx) cada torre exibe um indicador visual (check) quando `towerCurationStatus[towerId] === true`. Torres parcialmente curadas ficam destacadas em estado intermediario, incentivando a conclusao.

Testes: [src/features/reports/utils/__tests__/towerCurationStatus.test.js](../src/features/reports/utils/__tests__/towerCurationStatus.test.js) cobre casos de torre completa, incompleta, sem towerId, drafts com override e caption/includeInReport ausentes.

---

## Componentes UI principais

| Componente | Proposito |
|---|---|
| [ReportsView.jsx](../src/features/reports/components/ReportsView.jsx) | Container com tabs (Workspaces, Compostos, Dossies, Biblioteca) |
| [WorkspacesTab.jsx](../src/features/reports/components/WorkspacesTab.jsx) | Listagem de workspaces, curadoria por torre, badge de torres completas |
| [TrashExpandedModal.jsx](../src/features/reports/components/TrashExpandedModal.jsx) | Lixeira de fotos com paginacao, filtro e agrupamento por torre, arquivamento em lote |
| [UnclassifiedWorkspacesModal.jsx](../src/features/reports/components/UnclassifiedWorkspacesModal.jsx) | Modal global para classificar workspaces sem `inspection_id` |
| [WorkspaceMembersModal.jsx](../src/features/reports/components/WorkspaceMembersModal.jsx) | Gestao de membros (adicionar, remover, mudar role) |
| [ArchivedDeliveriesPanel.jsx](../src/features/reports/components/ArchivedDeliveriesPanel.jsx) | Historico de entregas imutaveis de um compound |
| [DeliveryUploadModal.jsx](../src/features/reports/components/DeliveryUploadModal.jsx) | Upload do arquivo final entregue (delivered_media) |
| [PhotoPreviewModal.jsx](../src/features/reports/components/PhotoPreviewModal.jsx) | Lightbox de curadoria (redesenho jun/2026): navegacao, legenda com autosave, incluir no `.docx`, lixeira, mini-mapa torre+foto, handoff "criar erosao" e painel "Cortar rodape da marca d'agua" (out/2026, atalho `C`, pre-visualizacao da faixa, desfazer). Ver [ui/ui-audit-report.md](ui/ui-audit-report.md) e a secao "Corte do rodape" abaixo |
| [PhotoLocationMiniMap.jsx](../src/features/reports/components/PhotoLocationMiniMap.jsx) | Mini-mapa Leaflet do lightbox: torre (`torresCoordenadas`) + ponto GPS da foto, distancia e direcao |
| [CircuitCheckNotice.jsx](../src/features/reports/components/CircuitCheckNotice.jsx) | Aviso de circuito vizinho na curadoria: quantas fotos estao perto de torres de outro empreendimento, por empreendimento e torre |
| [CampaignPhotoIntakeModal.jsx](../src/features/reports/components/CampaignPhotoIntakeModal.jsx) | Tela unica de captacao de fotos da campanha (EXIF: dia, torre, divergencias) com bloco Destinos (diario e/ou workspace); usada pelo wizard de vistoria e pelo import do workspace |
| [CreateErosionHandoffModal.jsx](../src/features/reports/components/CreateErosionHandoffModal.jsx) | Modal de chamada do handoff "criar erosao a partir da foto" (reusa `pendingErosionDraft` do DashboardView). Desde out/2026 deixa escolher a fonte do **ponto inicial da erosao**: torre cadastrada (padrao, coordenada absoluta) ou **GPS da foto** (para foto tirada em cima da erosao), mostra a distancia foto -> torre e entrega a foto como evidencia em `fotosPrincipais`; o rascunho leva `originPhoto` para o `ErosionFormModal` oferecer "Usar coordenada da foto" e o marcador roxo do GPS no mapa |
| [CompoundsTab.jsx](../src/features/reports/components/CompoundsTab.jsx) | Listagem e edicao de compounds; geracao DOCX |
| [ReportPreviewModal.jsx](../src/features/reports/components/ReportPreviewModal.jsx) | Previa do DOCX gerado antes do download (renderiza o `.docx` no navegador via `docx-preview`, fonte DM Sans auto-hospedada). Acionado pelo botao "Pre-visualizar" do [DeliveryCallout.jsx](../src/features/reports/components/DeliveryCallout.jsx) |
| [DossierTab.jsx](../src/features/reports/components/DossierTab.jsx) | Dossies de projeto (licencas, erosoes, workspaces) |
| [BibliotecaTab.jsx](../src/features/reports/components/BibliotecaTab.jsx) | Biblioteca de fotos do projeto (agregacao multi-workspace) |

---

## Anexo de fichas de erosao simplificada

O wizard de criacao/edicao do compound tem uma etapa dedicada a anexar fichas de erosao simplificada **apos as assinaturas** no DOCX final. O conteudo aparece sob o heading `ANEXO - FICHAS DE CADASTRO DE EROSÃO`, com uma pagina por erosao e ordenacao crescente pelo numero da torre.

Persistencia no `sharedTextsJson` do compound:
- `anexoFichasMode`: `none` (default) | `all` | `selected`.
- `anexoFichasErosionIds`: usado quando `anexoFichasMode = 'selected'`; array de ids de `erosions` (uma entrada por ficha).

> Nota de rotulos (jul/2026): a secao de fotos do compound usa o heading `INVENTÁRIO FOTOGRÁFICO` (antes `ILUSTRAÇÃO FOTOGRÁFICA`) e a ficha usa o rotulo `Altitude:` (antes o typo `Atitude:`). O toggle `includeCriticidadeTable` (default `false`) no [StepCabecalho.jsx](../src/features/reports/components/compound-wizard/StepCabecalho.jsx) insere a Tabela 1 (Grau de criticidade) na secao "Descricao das Atividades". O output do compound tambem forca `w:updateFields` para o Word recalcular o Sumario ao abrir.

O backend monta `renderModel.compound.anexoFichas = { erosions, projectName }` em [buildReportCompoundContext](../backend/utils/reportJobContext.js) quando o modo nao e `none`, reaproveitando `enrichErosionWithUtm`. O worker usa o helper `append_fichas_cadastro_to_document` ([worker/ficha_cadastro_renderer.py](../worker/ficha_cadastro_renderer.py)) — o mesmo codigo que a rota standalone `POST /api/erosions/fichas-cadastro/generate`.

---

## Jobs e worker

A geracao de DOCX, o processamento de KMZ grande e o export ZIP de fotos rodam no worker para nao bloquear a API. Flow basico:

1. API chama `POST /api/report-compounds/:id/generate` (ou endpoints similares de dossie/export) — insere linha em `report_jobs` com `status_execucao = 'queued'`.
2. Worker faz polling via `POST /api/report-jobs/claim` usando `x-worker-token`.
3. Worker baixa insumos (media assets, dados do compound) e gera o DOCX usando o template ativo de `report_templates`.
4. Worker faz upload do resultado como novo `media_asset` e chama `PUT /api/report-jobs/:id/complete` com os ids de saida.
5. UI observa o job (polling) e, quando `ready`, habilita download/entrega.

Configuracao do worker fica em [deploy/fly/**/worker.toml](../deploy/fly). Envs relevantes: `GEOMONITOR_API_URL`, `WORKER_API_TOKEN`, `WORKER_AUTO_POLL`, `WORKER_POLL_INTERVAL_SECONDS`, `WORKER_DOWNLOAD_MAX_ATTEMPTS`, `WORKER_DOWNLOAD_BACKOFF_BASE`.

### Identidade de marca do relatorio composto (AXIA)

O DOCX do compound — apresentado ao usuario como **"Relatorio de Monitoramento de Processo Erosivo"** (nome padrao quando nao informado) — segue o Manual de Comunicacao Visual da AXIA Energia. O grosso da identidade vem do tema do template [worker/assets/template_relatorio.docx](../worker/assets/template_relatorio.docx): paleta AXIA (Azul `#0000FF`, Azul-marinho `#0A003C`, Off-white `#FAF5F0`, Cinza `#A0B4D2`, Amarelo `#F9B50B`) e fonte **DM Sans com fallback Arial** (`altName` no `fontTable`, regra do manual 3.2 para docs abertos por terceiros). A transformacao e reproduzivel/idempotente via [worker/scripts/reskin_template_axia.py](../worker/scripts/reskin_template_axia.py); os realces de runtime ficam em `apply_axia_formatting_compound`/`apply_body_font`/`add_heading_paragraph` ([worker/docx_renderer.py](../worker/docx_renderer.py)) e seguem o manual secao 3: **corpo 11pt** justificado com **entrelinha apertada** (single, `before 0`/`after 6pt`); **hierarquia de titulos** em Azul-marinho — secao 14pt (estilo `Ttulo1`, fixado para nao herdar o corpo) e subtitulo de torre 12pt; **fotos coladas a legenda** (`keepNext`+`keepLines` no paragrafo da imagem, `keepLines` na legenda, em `add_photo_entry`) com **teto de altura de 16cm** para fotos verticais nao estourarem a pagina A4 (`_picture_size_kwargs` trava pela altura quando o retrato passaria da area util, sem depender de Pillow); e **capa padronizada** (modelo OOSEMB.RT.075) com a LT em CAIXA ALTA so na capa e as linhas canonicas `COVER_PROGRAM_LINE`/`COVER_REPORT_LINE` centralizadas (`update_cover_page_body`). A conformidade e travada por testes em [worker/tests/test_template_axia_brand.py](../worker/tests/test_template_axia_brand.py) e [worker/tests/test_runtime.py](../worker/tests/test_runtime.py). O identificador interno (`report_compound` / tabela `report_compounds`) permanece inalterado. Campos de controle do cliente (departamento Furnas, Nº do Documento, revisao) sao preservados.

**Fonte embutida + anexo de fichas.** O mesmo script embute as 4 estaticas DM Sans (`worker/assets/fonts/DMSans-*.ttf`, OFL) nos dois templates — `template_relatorio.docx` e o anexo `template_ficha_cadastro_erosao.docx` — via ofuscacao ECMA-376/OPC (odttf + `fontTable.xml.rels` + `embedTrueTypeFonts`), de modo que DM Sans renderiza mesmo sem a fonte instalada no destinatario. O template da ficha (usado tanto no anexo do compound quanto no relatorio standalone `ficha_cadastro`) recebe o mesmo re-skin de tema/fonte.

**Presets de estilo (por relatorio).** O wizard ([StepCabecalho.jsx](../src/features/reports/components/compound-wizard/StepCabecalho.jsx)) expoe um seletor "Estilo do relatorio" gravado em `sharedTextsJson.reportStyle` (pass-through, sem migracao). Os presets sao espelhados entre `REPORT_STYLES` ([wizardConstants.js](../src/features/reports/components/compound-wizard/wizardConstants.js)) e `REPORT_STYLE_PRESETS` ([docx_renderer.py](../worker/docx_renderer.py)) — **manter em sincronia** (mesmo padrao das cores do relatorio mensal): `axia` (DM Sans embutida, padrao), `axia-arial` (corpo Arial, sem depender do embed) e `axia-escuro` (capa escura/logo negativo, desabilitado ate existir o asset de logo negativo). O worker aplica o preset em `apply_axia_formatting_compound(document, preset)`.

### Texto padrao da Descricao das Atividades + Quadro 1 de criticidade

O step **Textos** do wizard ([StepTextos.jsx](../src/features/reports/components/compound-wizard/StepTextos.jsx)) oferece um botao **"Texto padrao"** na toolbar do `RichTextMini` para seções que tem um modelo pronto em `SECTION_TEMPLATES` ([wizardConstants.js](../src/features/reports/components/compound-wizard/wizardConstants.js)). Hoje so a `descricao_atividades` tem template — o texto típico da vistoria. A inserção é no cursor e não-destrutiva (campo vazio preenche; campo com texto insere no ponto do cursor).

O texto padrão inclui a linha-marcador `QUADRO_CRITICIDADE_MARKER` (`[inserir Quadro 1 de graduação de criticidade]`). Ao gerar o DOCX, o worker substitui essa linha pela **tabela do Quadro 1 (Graduação de Criticidade)** — 4 níveis (Baixo/Médio/Alto/Muito Alto) × 12 critérios — via `add_criticality_grading_table` ([docx_renderer.py](../worker/docx_renderer.py)). O marcador é o **único acoplamento frontend↔worker**: a constante existe nos dois lados e deve **ser mantida em sincronia** (`QUADRO_CRITICIDADE_MARKER` em [wizardConstants.js](../src/features/reports/components/compound-wizard/wizardConstants.js) e [docx_renderer.py](../worker/docx_renderer.py)). A detecção no worker (`is_quadro_criticidade_marker`) é tolerante a acentos/caixa e casa apenas linhas que começam com `[inserir quadro 1`, evitando falso-positivo no parágrafo descritivo "O Quadro 1 define...". Cobertura em [worker/tests/test_quadro_criticidade.py](../worker/tests/test_quadro_criticidade.py) e [RichTextMini.test.jsx](../src/features/reports/components/__tests__/RichTextMini.test.jsx).

---

## KMZ com fotos: export full-res, download e round-trip de organizacao

O export `POST /api/report-workspaces/:id/kmz` gera (no worker, kind `workspace_kmz`) um KMZ que
**embute todas as fotos do workspace em resolucao completa**, agrupadas por torre em pastas
`Torre N` / `Sem Torre`. Esse arquivo serve tanto para entrega quanto para o **round-trip de
organizacao**: o usuario abre no Google Earth Pro, arrasta as fotos de `Sem Torre` para a pasta da
torre correta, re-salva e re-importa — atribuindo a torre **sem reenviar as fotos**.

### Geracao resiliente (worker)

- [worker/kmz_renderer.py](../worker/kmz_renderer.py) faz **streaming**: monta o `doc.kml` a partir
  de metadados e entao baixa cada imagem -> grava no zip -> descarta o buffer. O pico de memoria
  fica em O(1 imagem) mesmo com centenas de fotos full-res (um workspace real chegou a ~500 MB).
- O download de cada media em [worker/runtime.py](../worker/runtime.py) (`download_media_content`)
  tem **retry com backoff** (`WORKER_DOWNLOAD_MAX_ATTEMPTS`, `WORKER_DOWNLOAD_BACKOFF_BASE`), entao
  um blip transitorio do MinIO nao derruba o job inteiro. Falha parcial vira aviso no `README.txt`
  e o job completa; so falha o job quando **todas** as fotos falham apos as retentativas
  (mensagem distinta de "workspace sem fotos com media").
- `process_workspace_kmz_job` ([worker/job_processor.py](../worker/job_processor.py)) **nao** usa o
  prefetch em memoria do DOCX — passa o downloader sincrono direto pro renderer.
- **Progresso ao vivo (estilo upload):** o renderer reporta `processed/total` (~a cada 5%, best-effort)
  via `PUT /api/report-jobs/:id/progress`, que grava `progress` no `workspace_kmz_request`. O polling
  de 5s do frontend traz isso de volta e a aba de Workspaces desenha uma barra
  (`buildKmzGenerationProgress` em [reportUtils.js](../src/features/reports/utils/reportUtils.js)):
  indeterminada na fila, percentual durante a renderizacao.

### Esquema de identidade do round-trip

Cada placemark exportado carrega `<ExtendedData>` com `photoId` + `mediaAssetId`, e a imagem e
nomeada `files/{photoId}.{ext}`. No re-import, [kmzProcessor.js](../backend/utils/kmzProcessor.js)
casa a foto existente por prioridade: **nome do arquivo (photoId) -> `ExtendedData.photoId` ->
`ExtendedData.mediaAssetId` -> `sha256` dos bytes** (rede de seguranca, caso o Google Earth
recompacte sem ExtendedData). A torre vem do `folderPath` da pasta organizada
([kmlParser.js](../backend/utils/kmlParser.js) agora expoe `extendedData` e `folderPath`). Foto
casada + torre nova => `save({ towerSource: 'kmz_organized' }, { merge:true })`; sem match => cria
(KMZ externo). Ver `summary` em [api-backend.md](api-backend.md#kmz).

**Reconciliacao dos curationDrafts.** A curadoria mantem um snapshot por foto em
`draft_state.curationDrafts` (autosave). Como o re-import grava a torre direto em `report_photos`
mas o draft antigo pode ter `towerId` vazio, sem cuidado o draft **mascara** a torre nova na UI
(card "Sem torre" enquanto o sidebar, que le `tower_id`, ja mostra a torre). Duas defesas: (1) o
`processKmzImport` atualiza, ao final, o `towerId` das entradas de `curationDrafts` das fotos cuja
torre foi (re)atribuida — preservando o resto do `draft_state` (best-effort, nao quebra o import);
(2) `buildWorkspacePhotoDrafts` ([reportUtils.js](../src/features/reports/utils/reportUtils.js)) usa
fallback `||` (nao `??`) para `towerId`/`caption`, de modo que um draft vazio nunca esconde o valor
persistido da foto.

### Download confiavel (frontend)

O KMZ full-res e grande demais para puxar como `Blob` em memoria (estourava a aba). Para asset
remoto (`backend === 'tigris'`, devolvido por `/media/:id/access-url`), o frontend
([mediaService.js](../src/services/mediaService.js) `resolveMediaDownload` +
[reportUtils.js](../src/features/reports/utils/reportUtils.js) `triggerUrlDownload`) **navega
direto ate a URL assinada do MinIO**, deixando o browser streamar pro disco. O nome amigavel e
preservado via `ResponseContentDisposition` na URL assinada (`createSignedAccessUrl({ downloadFileName })`
em [mediaStorage.js](../backend/utils/mediaStorage.js)). O discriminador e o campo `backend`, **nao**
a origem da URL — no homelab o MinIO publico fica sob o mesmo host do app (Caddy).

---

## Captacao unica de fotos (outubro/2026)

Um unico motor (`src/utils/photoCampaign/`: `exifMeta.js` le EXIF, `photoCampaignAnalysis.js` resolve torre/dia/divergencias) e uma unica tela de revisao (`CampaignPhotoIntakeModal`, em `src/features/reports/components/`) atendem as duas entradas de fotos de campanha. O caminho "so workspace" (sem vistoria) continua existindo.

- **Entrada pelo workspace** (`WorkspacesTab`, card "Importar Fotos"): `Select` do workspace alvo + botao "Selecionar fotos da campanha" abre a tela com o destino **workspace travado** no alvo e o destino **diario opcional** (vistoria vinculada por `inspection_id`, outra vistoria do projeto ou "Criar vistoria nova pelas fotos"). O KMZ organizado ficou num bloco proprio (`#rw-import-kmz`). `ReportsView.handleCampaignIntakeApply` aplica o diario (`mergeAnalysisIntoForm` -> `saveInspection`), vincula o workspace se ainda sem `inspection_id` e dispara `handleImportWorkspace({ importSource: 'photo_campaign', assignmentsByFileKey })`.
- **Entrada pelo wizard de vistoria** ("Preencher pelas fotos"): destino diario travado; destino workspace opcional. Ao marcar, o wizard salva a vistoria na hora (a troca de aba o desmonta), dispara `onPhotoImportHandoff` e o `DashboardView` guarda `pendingPhotoImport` (padrao de `pendingErosionDraft`, nunca em localStorage porque carrega `File`) e troca para a aba Relatorios. `ReportsView` consome uma vez: seleciona o projeto, pre-preenche o rascunho "Criar workspace" (`Campanha dd/mm – dd/mm`, vistoria vinculada) e, se ja existe workspace vinculado a vistoria, envia direto; senao mostra o aviso "N fotos da vistoria X aguardando envio" com "Enviar" (alvo = Select do import) e "Descartar".
- **Upload** (`uploadWorkspaceFile`): por arquivo envia `captureAt` (ISO com offset), `gpsLat/gpsLon`, `towerId` e `towerSource` (`exif_label`, `folder_path`, `gps_nearest`, `pending`); fotos desmarcadas na revisao nao sobem (`excludedCount`). Sem a tela (KMZ, drag legado) o EXIF e lido do proprio arquivo.
- **Assunto da foto** (`subject`: `torre` padrao, `acesso`, `contexto`): a 3a linha `ACESSO`/`CONTEXTO` da etiqueta EXIF ou a marcacao na revisao ("E acesso" nos avisos, toggle por foto na lista da torre) tira a foto das regras de divergencia de legenda e da a legenda padrao "Acesso a torre N". No lightbox o assunto e trocado pelo segmentado "Assunto" e salvo na hora; o grid mostra o badge "Foto de acesso". Persistido no payload da foto (whitelist em `normalizePhoto`).
- **Clima sugerido** (out/2026): ao chegar na revisao, o modal consulta `GET /api/weather/daily` (proxy Open-Meteo, ver [api-backend.md](api-backend.md#weather-apiweather)) no centroide GPS da campanha para o periodo das fotos; cada dia ganha badge "Clima: Chuva" e, expandido, o checkbox "Aplicar clima sugerido (chuvisco 6 h, 2 mm)" aceito por padrao. `mergeAnalysisIntoForm` grava o clima **so onde o dia ainda nao tem clima** (decisao do usuario: preenche se vazio, nunca sobrescreve); gap day com Chuva ja vem com o motivo `chuva`. Falha no Open-Meteo nao bloqueia nada (badge "Clima indisponivel"). No wizard de vistoria o botao "Sugerir clima" faz o mesmo para uma vistoria ja existente, usando o centroide das torres do diario (`projectTowersCentroid`).
- Rotulos: `formatTowerSourceLabel` / `formatImportSourceLabel` / `formatPhotoSubjectLabel` (`reportUtils.js`). Contrato dos valores em [api-backend.md](api-backend.md#fotos-ativas-trash-archive).

## Corte do rodape da marca d'agua (lightbox)

As fotos de campo saem do Timestamp Camera com a marca d'agua queimada nos pixels; a ultima linha e o rotulo de torre e as vezes vem errado. No lightbox de curadoria (`PhotoPreviewModal`, painel "Cortar rodape da marca d'agua", atalho `C`) o curador escolhe a faixa (padrao 45 px = 1 linha em fotos 1920x1080; preset 90 px = 2 linhas) com pre-visualizacao sobre a foto e dispara `POST /report-workspaces/:id/photos/:photoId/crop-footer`.

- Backend: `utils/photoFooterCrop.js` (`cropPhotoFooter` / `undoPhotoFooterCrop`) sobre `utils/imageCrop.cropBottomBand` (auto-orient + `withMetadata()`, que mantem o marcador Exif/JFIF exigido pelo python-docx).
- O binario e sobrescrito no **mesmo** `storage_key`; a curadoria (legenda, torre, include, GPS) vive nas colunas de `report_photos` e nao muda. O `media_asset` recebe sha256/size novos.
- Antes de cortar, o original vai para um objeto irmao `<storage_key>.orig-<timestamp>` (sem linha em `media_assets`) e a operacao fica em `report_photos.payload.cropHistory[]` (`{ at, by, pixels, percent, backup, prevSha256, newSha256 }`). "Desfazer corte" regrava o original e apaga o backup.
- **Retencao dos backups (out/2026):** `rules_config.retencao.backup_corte_dias` (Admin > Retencao, default 30) define por quanto tempo o original fica guardado. Apos cada corte/desfazer/lote no workspace, `purgeExpiredCropBackups` (em `utils/photoFooterCrop.js`, via `reportPhotoRepository.listWithCropHistoryByWorkspace`) roda em segundo plano e apaga os backups vencidos, marcando a entrada do historico com `backup: null` e `purgedAt` (a auditoria do corte permanece; o undo passa a responder 409 `BACKUP_UNAVAILABLE`). Rota manual `POST .../photos/purge-crop-backups`. Nao ha job periodico no backend: a retencao e disparada pelo uso, como a da lixeira.
- **Corte em lote por torre (out/2026):** no grid agrupado por torre, o cabecalho da torre tem "Cortar rodape (N)" (so com permissao de escrita); abre uma confirmacao com a faixa em px (45 = 1 linha) e "Pular fotos ja cortadas" (ligado), e chama `POST .../photos/crop-footer-batch`. O lightbox informa o prazo de guarda do original no painel de corte.
- Frontend: apos cortar/desfazer, `ReportsView` substitui a foto na lista e invalida o object URL em `photoPreviewUrls` para thumb e lightbox baixarem o binario novo.

## Circuitos paralelos: aviso no import e recalculo de distancias (dezembro/2026)

Circuitos em torres distintas sao empreendimentos separados (ex.: `ADRITU` e `ADRITU2`), com numeracao de torres parecida. Foto de um circuito importada no workspace do outro passa despercebida pelo numero da torre.

- **Aviso de circuito vizinho**: `GET /api/report-workspaces/:id/photos/circuit-check` (link `circuitCheck` do workspace) devolve as fotos ativas com GPS que estao dentro do raio de torre de outro empreendimento e pelo menos duas vezes mais perto dela do que das torres do proprio. O fator evita avisar foto tirada no meio de dois circuitos, onde a distancia nao decide. A regra olha qualquer empreendimento, nao so o circuito irmao: linha que cruza tambem aparece. O calculo e feito na leitura, entao acompanha mudancas de tracado e vale para workspaces antigos.
- **Na tela**: o `ReportsView` consulta ao abrir o workspace e de novo ao fim do import, quando mostra um toast com o total. O `CircuitCheckNotice` fica acima da lista de torres da curadoria, e o lightbox mostra, na foto marcada, a torre vizinha e as duas distancias. E so informativo: mover a foto continua sendo decisao de quem cura. Falha na consulta nao bloqueia o import nem a curadoria.
- **Recalculo quando o tracado muda**: `projectGeometryRepository.upsertFromProject` compara a geometria antes e depois do save e devolve `{ changed }`. Com mudanca, `projectRepository.save` chama `reportPhotoRepository.recomputeDistancesByProject`, que atualiza `distance_to_axis_m`, `distance_to_tower_m`, `inside_right_of_way` e `inside_tower_radius` (colunas e copia no `payload`) so das fotos com GPS, sem `manual_override` e cujo valor mudou. Nao altera `updated_at`, que desempata a ordem da listagem. Erosoes nao entram: a distancia delas alimenta a criticidade e so muda em novo save da erosao.
- **Tracado trocado direto no banco** (carga por SQL nao passa pelo save): `node scripts/recomputePhotoDistances.js --projects=A,B` mostra quantas fotos mudariam; `--apply` grava; `--rebuild-geometry` reconstroi antes a geometria materializada a partir do payload.

## Referencias

- API HTTP: [api-backend.md](api-backend.md)
- Visao nao-tecnica: [visao-geral-sistema.md](visao-geral-sistema.md)
- Migracoes SQL: [backend/migrations/](../backend/migrations)
- Repositorios Postgres: [backend/repositories/](../backend/repositories)
