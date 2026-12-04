# UI Audit Report - Active Flows

Date: 2026-03-05
Scope: auth, app shell, dashboard and lazy-loaded active tabs.
Method: `ui-standardization` + iterative `ralph-loops`.

## Baseline Summary

- `InspectionFormWizardModal.jsx` raw controls: `51`
- Token gate matches (`focus:ring-blue|focus:border-blue|bg-[#eef3fb]` in `src/views src/layout src/features`): `>0`
- Hardcoded app background (`bg-[#eef3fb]`): present in `AppShell` and `AuthView`
- UI test baseline (target suite): 4 failing tests

## Implemented Changes

1. Foundation and primitives
- Added semantic color aliases in `tailwind.config.js` (`app`, `neutral`, `info`, expanded `brand` scale).
- Added app background token in `src/styles.css` via `--app-bg`.
- Added visible keyboard focus ring to `src/components/ui/Button.jsx`.
- Added `src/components/ui/Textarea.jsx`.
- Added `src/components/ui/IconButton.jsx`.
- Updated `src/components/ui/index.js` exports.

2. Critical hotspot (inspection wizard)
- Refactored `src/features/inspections/components/InspectionFormWizardModal.jsx`.
- Replaced multiple ad-hoc controls with `Button`, `IconButton`, `Input`, `Select`, `Textarea`.
- Removed blue hardcoded focus/background classes and converged to brand/info tokens.

3. Secondary hotspots
- Refactored key actions in `src/features/projects/components/ProjectsView.jsx` to `Button`/`IconButton`.
- Refactored parts of `src/features/projects/components/KmlReviewModal.jsx` to use `Input`.
- Refactored report/work follow-up form controls in `src/features/followups/components/FollowupsView.jsx` to `Input/Select/Textarea`.
- Refactored JSON editor field in `src/features/admin/components/AdminView.jsx` to `Textarea`.

4. Global consistency
- Replaced `bg-[#eef3fb]` with `bg-app-bg` in:
  - `src/layout/AppShell.jsx`
  - `src/views/AuthView.jsx`
- Extracted dashboard chart colors to semantic map:
  - Added `src/features/monitoring/utils/monitoringColors.js`
  - Updated `src/views/DashboardView.jsx` to consume semantic color helpers.

5. Test hardening
- Fixed prior failing tests:
  - `KmlReviewModal.test.jsx` accent expectation (`Válidas`).
  - `FollowupsView.test.jsx` selection logic by semantic row lookup and heading.
  - `DashboardView.monitoring.test.jsx` header expectation alignment (`Status op.`).
- Added new primitive regression tests:
  - `src/components/ui/__tests__/Button.test.jsx`
  - `src/components/ui/__tests__/Textarea.test.jsx`

## After Metrics

- `InspectionFormWizardModal.jsx` raw controls: `10` (from `51`)
- Token gate matches (`focus:ring-blue|focus:border-blue|bg-[#eef3fb]`): `0`
- Hardcoded app background matches (`bg-[#eef3fb]`): `0`
- `Button` focus-visible rule present: `1` (enforced in base class)

## Validation Evidence

- Target UI suite:
  - `npm run test -- src/components/ui/__tests__/Button.test.jsx src/components/ui/__tests__/Textarea.test.jsx src/layout/__tests__/AppShell.test.jsx src/features/projects/components/__tests__/ProjectsView.test.jsx src/features/projects/components/__tests__/KmlReviewModal.test.jsx src/features/followups/components/__tests__/FollowupsView.test.jsx src/features/inspections/components/__tests__/InspectionsView.wizard.test.jsx src/views/__tests__/DashboardView.monitoring.test.jsx`
  - Result: all tests passed.
- Build:
  - `npm run build`
  - Result: success.

## Remaining P3/P4 Items

- Some table-heavy modules still keep native controls for dense editing grids where primitive wrappers can degrade table compactness.
- Optional next pass:
  - Introduce table-optimized field primitives (`InlineInput`, `InlineSelect`, `InlineTextarea`) without label wrapper.
  - Continue migrating remaining ad-hoc buttons in low-traffic areas.

---

## Components added after 2026-03-05 (reports module)

The `reports` feature area grew substantially in April 2026, adding five new modals/panels to support the workspace trash/archive pipeline and member management. All of them reuse the design primitives (`Button`, `Input`, `Textarea`, `Modal`, `Select`, `IconButton`, `SearchableSelect`) audited above — no new ad-hoc controls were introduced.

### `src/features/reports/components/TrashExpandedModal.jsx`

Large modal for the photo trash. Props: `open`, `onClose`, `photos`, `onRestore`, `onArchive`, `onEmpty`, `onArchiveOlder`.

- Sort options (`SORT_OPTIONS`): deleted desc/asc, caption A-Z, tower A-Z.
- Paginated list: `PAGE_SIZE = 24` default, selectable via `Select` (`[12, 24, 48, 96]`).
- Tower filter dropdown (`Select`) tied to `groupPhotosByTower()` output, letting operators apply bulk restore/archive to a single tower.
- Bulk archive uses `OLD_THRESHOLD_DAYS = 30` as the default retention horizon.
- Uses `Button` for primary actions and preserves focus ring tokens from the primitives.

### `src/features/reports/components/ArchivedDeliveriesPanel.jsx`

Panel embedded in the compound detail screen showing versioned deliveries. Props: `compoundId`, `compoundName`, `refreshToken`, `showToast`.

- Lists `report_archives` rows returned from `listArchives(compoundId)`.
- Two download variants per row (`generated`, `delivered`) via `Button`; disabled state when no `deliveredMediaId`.
- SHA256 rendered truncated (`shortSha` helper) for visual inspection.
- No bespoke styling — relies on `Button` primitive and existing brand tokens.

### `src/features/reports/components/UnclassifiedWorkspacesModal.jsx`

Global modal to retroactively link workspaces lacking `inspection_id`. Props: `open`, `unclassifiedWorkspaces`, `inspections`, `projectNamesById`, `busy`, `onAssign`, `onCreateInspection`.

- Fires independently of the active filter in `WorkspacesTab`, exposing every pending workspace regardless of UI state.
- Per-row `Select` with inspections indexed by project, sorted by `dataInicio` desc.
- Inline "create inspection" form (`Input` + `Button`) avoids a modal-in-modal pattern.
- Keyboard nav preserved via the primitives' focus ring.

### `src/features/reports/components/DeliveryUploadModal.jsx`

Upload wizard for final delivery files (`.pdf` or `.docx`). Props: `open`, `onClose`, `compoundId`, `compoundName`, `userEmail`, `onDelivered`, `showToast`.

- Step machine (`step` state: `idle → creating → uploading → attaching → done`) with `Button` primary disabled while step ≠ idle.
- File input accepts `application/pdf` and `.docx` via both `type` and extension whitelist.
- SHA256 computed client-side (`computeFileSha256`) before upload for integrity.
- Notes via `Textarea` primitive.

### `src/features/reports/components/WorkspaceMembersModal.jsx`

Member management for a workspace. Props: `open`, `onClose`, `workspaceId`, `workspaceName`, `canManage`.

- Role picker via `Select` with options `owner` / `editor` / `viewer`.
- User picker uses `SearchableSelect` for large user lists.
- Role badges use Tailwind color tokens (`amber`, `sky`, `slate`) consistent with existing status chips elsewhere.
- Delete uses `IconButton` with `canManage` gating; the API refuses to remove the last `owner`.

## Components added after 2026-04-18 (erosion photo curation)

### `src/features/erosions/components/ErosionPhotosPickerModal.jsx`

Modal de 2xl para selecionar ate 6 fotos principais de uma erosao, agregando fotos de todos os workspaces do mesmo `projetoId`. Props: `open`, `erosion`, `project`, `userEmail`, `onClose`, `onSaved`, `onRequestCreateWorkspace`.

- Reusa primitives `Modal`, `Button`, `IconButton`, `Select` (children-based), `EmptyState` e `AppIcon`.
- Reordenacao via setinhas `arrow-up` / `arrow-down` (sem dnd-kit; setinhas sao `IconButton variant="outline" size="sm"`).
- Grid de thumbnails usa `<button aria-pressed>` com borda/ring do token `brand-600` para indicar selecao — card-like clickable, padrao ja aceito no codebase para toggles visuais.
- Persiste via `saveErosion({ id, fotosPrincipais }, { merge: true })` — nao cria rota nova.
- **Modo controlado (junho/2026):** props opcionais `onConfirm(fotosPrincipais)` e `title`. Quando `onConfirm` e passado, o modal devolve a selecao ao caller em vez de chamar `saveErosion`, e nao exige `erosion.id` (basta um `erosion` sintetico `{ projetoId, fotosPrincipais }`). Usado pelo wizard de criacao (`ErosionFormModal`) para escolher fotos antes de a erosao existir. Sem `onConfirm`, o comportamento legado (persiste direto) e preservado.

### `src/features/erosions/components/EnsureErosionWorkspaceModal.jsx`

Cria um workspace dedicado para armazenar fotos quando o projeto nao tem nenhum. Props: `open`, `projectId`, `projectName`, `defaultName`, `userEmail`, `onClose`, `onCreated`.

- Usa `Modal size="md"`, `Input`, `Button`.
- Marca o workspace com `draftState.purpose = 'erosion_photos'` (sem impacto em `classification`).
- Backend adiciona criador como `owner` automaticamente.

### `src/features/erosions/components/ErosionPhotoLightbox.jsx`

Preview read-only reutilizado pelo modal de detalhes (grid de thumbs). Props: `open`, `photo`, `index`, `total`, `onClose`, `onPrev`, `onNext`.

- Reusa `Modal size="2xl"` e `MediaImage`.
- Footer com navegacao prev/next (`Button outline` + icones chevron) quando `total > 1`.

### `src/components/MediaImage.jsx` + `src/hooks/useMediaAccessUrl.js`

Componente novo em `components/` (nao em `features/`) porque e util a qualquer parte da UI que precise renderizar um `<img>` a partir de um `mediaAssetId`. Resolve a URL via `downloadMediaAsset` + `URL.createObjectURL`, com cache global por id e revogacao no unmount. Fallback com icone `image-off` quando falha.

### `src/context/ToastContext.jsx` (extensao)

Adicionado `useOptionalToast()` que retorna um stub `{ show: () => {} }` quando nao ha `ToastProvider`. Padrao recomendado pelo CLAUDE.md para componentes instalados em telas testadas sem provider wrapping.

### `src/components/AppIcon.jsx` (aliases novos)

`camera`, `image`/`photo`, `image-off`, `arrow-up`, `arrow-down` — usados no picker, lightbox e fallback de `MediaImage`.

## Novo primitive `Tabs` (abril/2026, feature de LOs)

Adicionado `src/components/ui/Tabs.jsx` como primeiro primitive de tabs do projeto — nao existia anteriormente. Consumido inicialmente pelo redesign do modulo de Licencas (modal de LO segmentado em 7 abas e pagina de detalhe com 4 abas).

- **API**: `<Tabs items={[{key, label, icon?, badge?}]} activeKey onChange ariaLabel className? />`. Controlled: o caller guarda o `activeKey`.
- **Acessibilidade**: `role="tablist"`/`role="tab"`/`aria-selected`. Setas Left/Right + Home/End movem selecao com foco e atualizam `activeKey` automaticamente.
- **Visual**: linha inferior `border-b-2` no item ativo, cor `brand-600`. Itens inativos em `text-slate-500` com hover `text-slate-800`. Sem hex literal — tudo via tokens.
- **Fallback**: se `activeKey` nao pertencer a `items`, o primitive chama `onChange(items[0].key)` no primeiro efeito.
- **Testes**: `src/components/ui/__tests__/Tabs.test.jsx` (4 casos: render, click, keyboard nav, activeKey invalido).

Usar sempre que um container precise alternar entre paineis sem criar componentes separados. Nao criar mais abas ad-hoc com `<button className="border-b">` no projeto.

## Redesign do modulo de Licencas de Operacao (abril/2026)

PR grande que refatorou `src/features/licenses/components/LicensesView.jsx` em cima dos primitives do barrel. Itens introduzidos:

- **`LicenseCard`** (`src/features/licenses/components/LicenseCard.jsx`) — card enriquecido com titulo contextual (`LO Nº X — Empreendimento`), subtitulo `orgao · esfera · UF` e chips de status (periodicidade, proximo vencimento com tone warning/danger, flag erosiva) via `Badge`. Deprecia o header `<h3>{numero}</h3>` solto do card antigo.
- **`LicenseDetailView`** (`src/features/licenses/components/LicenseDetailView.jsx`) — painel full-screen ativado por URL param `?license=ID`. Quatro abas: Resumo (dois `<section>` grid), Condicionantes (reusa `LicenseConditionsSection`), Documentos (reusa `LicenseFilesSection`), Historico. Usa `Tabs` primitive.
- **`LicenseFiltersBar`** (`src/features/licenses/components/LicenseFiltersBar.jsx`) — barra de filtros composta (busca texto, multi-select de orgaos em popover, select esfera, date input de vencimento, checkbox "so com acomp. erosivo"). Segue o padrao flat + reset de `BibliotecaTab`.
- **`useLicensesFilters`** (`src/features/licenses/hooks/useLicensesFilters.js`) — hook que encapsula estado + aplicacao dos filtros. Retorna `{ filters, setFilter, reset, apply(licenses, projectsById), isEmpty }`. Testado com 7 casos em `__tests__/useLicensesFilters.test.jsx`.
- **`LicenseFormModal` em abas** — o modal antigo de ~30 campos em scroll unico agora se divide em 7 abas (Identificacao, Vigencia, Cronograma, Cobertura, Condicionantes, Documentos, Observacoes). Cada aba sub-componente proprio. Campos reusam `Input`, `Select`, `SearchableSelect`, `Textarea`, `RangeSlider` — zero controle ad-hoc novo.
- **Helpers puros** em `src/features/licenses/utils/licenseCardFormat.js` (`buildLicenseTitle`, `buildLicenseSubtitle`, `buildLicenseChips`, `daysUntil`) testados em `__tests__/licenseCardFormat.test.js` (11 casos).

A secao "exige acompanhamento erosivo" permanece como callout amber (alinhado ao warning do projeto). Roteamento por URL param (`?license=ID`) foi escolhido por fidelidade ao projeto — o app nao usa React Router; seguimos o padrao ja presente em `App.jsx:8` (`?uiReview=sidebar`) e `?token` do reset-password.

## Redesign do lightbox de curadoria de fotos (junho/2026)

Design handoff hi-fi (`design_handoff_preview_foto`) reprojetou o `PhotoPreviewModal` da curadoria de Relatorios, trocando os botoes de texto (Anterior / Proxima / Salvar) por uma lightbox icon-first. Itens introduzidos:

- **`PhotoPreviewModal`** (`src/features/reports/components/PhotoPreviewModal.jsx`) — reescrito sobre o `Modal` (size `2xl`) em 3 faixas: header com tile de icone + ID mono + toolbar (`download`, `trash-2` com confirmacao inline `dangerGhost`, fechar); palco escuro (`bg-slate-950`) limpo (sem overlays); painel lateral 340px com card de metadados, acao `.docx` (estado verde quando incluida), legenda com **autosave** (sem botao Salvar: debounce 650ms -> "Salvando..." -> "Salvo automaticamente"), mini-mapa e acao "Criar erosao". **Navegacao e contador ficam no rodape** (barra central de setas `IconButton outline` + `N / TOTAL`), nao sobre a foto — decisao final do handoff (`data-nav/counter="footer"`). Legenda usa campo **preenchido** (`Textarea variant="filled"`) e os rotulos sao **sentence-case** ("Legenda da foto", "Localizacao da foto"), nao micro-label maiusculo. Atalhos: setas navegam, `E` inclui, `Del` lixeira.
- **`PhotoLocationMiniMap`** (`src/features/reports/components/PhotoLocationMiniMap.jsx`) — mini-mapa Leaflet (152px) com torre (quadrado) + foto (circulo) ligados por polilinha tracejada, `fitBounds` e rodape com distancia+direcao. Degrada quando falta coordenada. Reusa `react-leaflet` + `L.divIcon` (primeiro `import L from 'leaflet'` direto no `src/`, alem do `AppIcon`).
- **`CreateErosionHandoffModal`** (`src/features/reports/components/CreateErosionHandoffModal.jsx`) — modal de chamada (size `sm`) que confirma o contexto e dispara o handoff "criar erosao a partir da foto". Reusa o mecanismo `pendingErosionDraft` do `DashboardView` (mesmo fluxo Vistorias->Erosoes): `ReportsView.handleCreateErosionFromPhoto` -> `onOpenErosionDraft` -> abre o `ErosionFormModal` pre-preenchido. **Out/2026:** o modal ganhou o seletor segmentado "Ponto inicial da erosao" (`Button size="sm" aria-pressed`: Torre cadastrada | GPS da foto; padrao Torre, GPS desabilitado sem coordenada na foto) com as duas coordenadas e a distancia (`formatPhotoDistanceLabel`); `onConfirm({ pointSource })`. O rascunho passa a levar `originPhoto` e a foto como `fotosPrincipais`. No `ErosionFormModal`, botao `ghost sm` "Usar coordenada da foto" ao lado de "Usar coordenada da torre", marcador roxo (`#a78bfa`) do GPS da foto no mapa interativo com item na legenda e linha "Ponto atual = GPS da foto RPH-.." / "= torre N" (`data-testid="erosion-point-source"`).
- **`Modal`** ganhou slot opcional `headerActions` (ReactNode antes do botao fechar) — usado pela toolbar do lightbox. Aditivo, nao afeta usos existentes.
- **`Textarea`** ganhou `variant` `default` | `filled` — `filled` = fundo `app-surfaceMuted` + borda transparente, volta a branco no foco (estilo "preenchido" do handoff). Aditivo (default mantem o comportamento atual).
- **Helpers puros** em `reportUtils.js` (`findTowerCoordinate`, `getPhotoCoordinate`, `haversineMeters`, `bearingToCompassPt`, `formatPhotoDistanceLabel`, `formatImportSourceLabel`) — testados em `__tests__/reportUtilsGeo.test.js`. Coordenadas da torre vem de `project.torresCoordenadas` (casadas por numero); distancia reusa `photo.distanceToTowerM` (PostGIS) com fallback haversine.
- **Aliases novos no `AppIcon`**: `hash`, `folder-input`, `radio-tower`, `file-plus-2`, `cloud-check`, `map-pin`, `check-circle-2`.

Sem rota nova (todos os endpoints ja existiam: `PUT .../photos/:id` para legenda+includeInReport, `POST .../photos/:id/trash`). Testes: `PhotoPreviewModal.test.jsx`, `PhotoLocationMiniMap.test.jsx`, `CreateErosionHandoffModal.test.jsx`, `reportUtilsGeo.test.js` e caso de handoff em `ReportsView.test.jsx`.

### Corte do rodape da marca d'agua no lightbox (outubro/2026)

Mockup aprovado no Claude Design (artefato `N2CL86a8NBSHnXEKiMfd91`, artboard 2). O `PhotoPreviewModal` ganha o painel **"Cortar rodape da marca d'agua"**, retraido por padrao, no painel lateral abaixo da legenda:

- `IconButton` `crop` no `headerActions` (antes da lixeira, `aria-pressed` quando aberto) e atalho **C** (ignorado em campos de texto; dica no rodape).
- Cabecalho do painel e um `<button aria-expanded>` com icone, titulo, `Badge neutral` ("45 px · 1 linha" ou "Cortada · N px" quando ha `photo.cropHistory`), tecla e chevron. Corpo: presets `Button sm` "1 linha" / "2 linhas" (`aria-pressed`), `Input type=number` (1..400), `RangeSlider single` (0..200, novo modo do primitive), hint e acoes "Cancelar" / "Cortar N px" (`disabled` com `busy = photo-crop:<id>`); "Desfazer corte" quando ha historico.
- **Pre-visualizacao** so com o painel aberto: faixa `bg-danger/40` com borda tracejada sobre a base da imagem, altura = `pixels * alturaRenderizada / naturalHeight` (mede `naturalWidth/Height` e `clientWidth/Height` no `onLoad` e no `resize`, respeitando o `object-contain`), mais um chip "Remove N px". Default de pixels proporcional a altura real (45 px em 1080).
- Fluxo: `ReportsView.handleCropPhotoFooter`/`handleUndoPhotoFooterCrop` chamam os services (`cropWorkspacePhotoFooter`/`undoWorkspacePhotoFooterCrop`), substituem a foto na lista e invalidam o object URL em `photoPreviewUrls` (thumb e lightbox recarregam o binario novo). Nenhum controle cru novo.
- Testes: `PhotoPreviewModal.test.jsx` (bloco "cortar rodape"), `RangeSlider.test.jsx`, `services/__tests__/reportWorkspaceService.test.js`.

## Dashboard de campanhas em Acompanhamentos (junho/2026)

Parte do programa de adocao do design handoff. `FollowupsView` ganhou um **dashboard de
campanhas de monitoramento** no topo, montado 100% client-side a partir das `reportRows`
(ocorrencias project×mes que a tela ja recebia via `DashboardView`). **Nenhuma migration,
endpoint ou contrato de API novo.**

- **Logica pura** em `src/features/followups/utils/followupCampaigns.js` — `buildCampaigns`
  (uma campanha por janela de entrega), `followupDue` (estados entregue/atrasada/proxima≤45d/
  em_dia, reusando `daysUntilDue` da reportRow), `deriveCampaignStage`/`followupStageStates`
  (pipeline Planejamento→Campo→Curadoria→Relatorio→Emissao a partir do status operacional +
  vistorias reais), `buildCampaignKpis`, `projectsWithoutSchedule`, helpers de periodo/torres
  de vistoria. Testada em `__tests__/followupCampaigns.test.js` (8 casos).
- **Componentes novos** em `src/features/followups/components/`: `FollowupCampaignsDashboard`
  (orquestrador: KPIs + filtro + cards + emissoes + modal), `FollowupKpiBar` (KPIs clicaveis =
  filtro rapido; tile via `<button aria-pressed>`, mesmo padrao visual-toggle ja aceito no
  `ErosionPhotosPickerModal`), `FollowupCampaignCard`, `FollowupPipeline`,
  `FollowupEmissionsPanel`, `ScheduleFieldModal` (Agendar campo — `Modal`+`Input`+`Textarea`).
  Tudo sobre primitivos `Card`/`Badge`/`Button`/`IconButton`/`Select`.
- **Hook** `useFollowupCampaignFacets` — carrega `listReportCompounds()` + `listArchives()` uma
  vez para a timeline de Emissoes; **degrada** para vazio/erro sem quebrar a tela. As facetas de
  relatorio/emissao por campanha vem do proprio status operacional/`deliveredAt` da reportRow
  (compounds nao carregam vinculo de projeto — so `workspaceIds` —, entao nao sao mapeados por
  campanha; o painel de Emissoes e cross-cutting, indexado por compound).
- **Sem regressao**: as duas tabelas operacionais (entregas de relatorio com edicao inline +
  obras em erosoes) foram **preservadas integralmente** numa secao recolhivel `<details>`
  "Detalhes operacionais". `FollowupsView.test.jsx` mantem os 2 casos originais e ganhou 1 caso
  do dashboard.
- **Navegacao** entre abas: `FollowupsView` recebe `onNavigate` (ligado a `setActiveTab` no
  `DashboardView`); cards/painel navegam para `inspections`/`visit-planning`/`georelat`/`projects`.
- **`AppIcon.jsx`** — aliases novos `send`, `timer`, `calendar-clock`, `calendar-plus`,
  `calendar-check`, `arrow-up-right`.

Otimizacao futura (nao neste PR): endpoint de agregacao `GET /api/report-campaigns` para
eliminar o enriquecimento client-side, se a performance pedir. O agendamento de campo e estado
de sessao (sem persistencia) por enquanto.

## Redesign de Empreendimentos + acentos do Login (junho/2026)

Parte do programa de adocao do design handoff (1 PR por view). So apresentacao — nenhuma
mudanca de modelo, servico ou contrato de API.

- **`ProjectsView` toolbar** — alem de Busca + Tipo, ganhou `Select` "Ordenar por"
  (Ordem de cadastro / Nome / Pendencias primeiro / Proxima entrega) e um toggle
  "Com pendencias (N)". O toggle e o primitive `Button variant="outline"` com `aria-pressed`
  e estado amber (`!bg-amber-100 !border-amber-300 !text-amber-800`, important para vencer a
  precedencia do Tailwind sobre o `bg-white` do variant) — sem `<button>` ad-hoc.
- **Card do empreendimento** — o corpo deixou de ser uma lista vertical de `<strong>label:</strong>`
  e virou a **grade de 3 stats** (Vistorias / Dias vistoriados / Torres/dia util, `tabular-nums` +
  `text-2xs uppercase`) seguida do callout **"Proxima entrega"** com a linha de periodicidade
  (`periodicidade · meses · ano base`). Adicionado chip de georreferenciamento (`satellite`,
  verde quando ha torres com GPS, amber quando nao). `shadow-sm` → `shadow-card`. Header, rodape
  (Vistorias / Tracar rota / Importar / Exportar KML), route planner e fluxos de KML
  permanecem intactos (sem regressao).
- **Helper puro novo** `getProjectNextDelivery(project, referenceDate?)` em
  `features/projects/utils/reportSchedule.js` — reusa `buildProjectReportOccurrences` (ja trata a
  paridade do ano base bienal) e devolve `{ month, year, monthsAway, label }`. Usado tanto no
  callout do card quanto na ordenacao "Proxima entrega". Testado em `reportSchedule.test.js`.
- **Login (`src/views/AuthView.jsx`)** — restauracao de acentos nas strings de UI e mensagens
  (`aprovacao`→`aprovação`, `redefinicao`→`redefinição`, `Forca`→`Força`, `Maiuscula`,
  `Minuscula`, `Numero`, `rapido`, `invalido`, `nao foi possivel a acao`, etc.) para casar com o
  kit e com o Dashboard. Novo teste `src/views/__tests__/AuthView.test.jsx` (mocka
  `useAuth`/`useToast`) guarda os acentos.
- **`AppIcon.jsx`** — alias novo `satellite`. (O menu ⋯ do kit foi deixado de fora deste PR;
  o card mantem as acoes em rodape, sem `more-horizontal`.)

## Adocao do design handoff em Erosoes (junho/2026)

2a view do programa de adocao do estilo do handoff. Diff afiado kit×live (o kit e eng.-reversa do app):
a maior parte ja batia (project picker buscavel, header do card, painel de relatorio, mini-form de evento
inline, lightbox). Gaps reais adotados (so apresentacao, sem mexer no engine/modelo/servicos):

- **Card clicavel** (`ErosionCardGrid.jsx`): `article` vira `role=button` (Enter/Espaco abre detalhes), com
  rodape "Ver detalhes" + acoes Navegar/Editar/Excluir em `IconButton` (`ghost`/`dangerGhost`) e
  `stopPropagation` — mesmo padrao do card de Vistorias.
- **Wizard do cadastro** (`ErosionFormModal.jsx`): o form de scroll unico vira **4 etapas** (Cadastro /
  Caracterizacao / Localizacao / Medidas e revisao) com **indicador de etapa** clicavel (check nas
  concluidas + conector) e **banner de criticidade ao vivo** no topo. As secoes existentes continuam
  montadas e sao alternadas por `hidden` (so a etapa ativa aparece) — preserva todo o save/validacao e
  mantem os testes que consultam campos por id. Footer ganha Voltar/Avancar; Salvar continua sempre
  disponivel.
- **Fotos do workspace no wizard (junho/2026):** na etapa "Medidas e anexos" o campo legado "Fotos (links,
  um por linha)" foi **substituido** por um seletor de fotos do banco de fotos. Botao "Selecionar fotos do
  workspace" abre o `ErosionPhotosPickerModal` em **modo controlado** (`onConfirm`), montado lazy so quando
  aberto; a selecao vai para `formData.fotosPrincipais` (preview com thumbnails `MediaImage` + reordenar/
  remover) e e persistida no save junto com a erosao. O normalizador de formulario passa a seedar
  `fotosPrincipais` ao editar, evitando que um save por merge apague as fotos existentes. O dado legado
  `fotosLinks` segue preservado no payload (so saiu da UI do wizard).
- **Filtro por torre no picker (junho/2026):** o `ErosionPhotosPickerModal` recebe `erosion.torreRef` e
  abre **filtrado pela torre da erosao** por padrao, com dropdown `<Select>` "Torre" (`Todas (N)` / cada
  torre com contagem / `Sem torre`). Match via `normalizeTowerToken` ([reportUtils.js](../../src/features/reports/utils/reportUtils.js)) entre `photo.towerId` e `torreRef` (mesmo formato normalizado); rotulo via `formatTowerLabel`. Vale tambem no modal de detalhes (ja passa a erosao real). EmptyState ganha acao "Ver todas as torres" quando a torre filtrada nao tem fotos.
- **Correcoes de impressao da ficha** (`erosionPdfTemplates.js`, junho/2026): (a) grid de "Fotos principais"
  passou a `repeat(2, minmax(0, 1fr))` com imagens responsivas (`width:100%; aspect-ratio:4/3`) em vez de
  largura fixa `8cm` que estourava a pagina; `@page { size:A4; margin:12mm }`. (b) `print-color-adjust: exact`
  universal para o Chrome nao remover os fundos no print (default "background graphics" off) — corrige o **pin
  do mini-mapa que saia branco** e preserva chips/badges/highlights.
- **Timeline do details modal** (`ErosionDetailsModal.jsx`): a timeline com dots ja existia; corrigida a
  cor do marcador de acompanhamento (`before:bg-*` por tipo: obra=indigo, autuacao=amber, sistema=slate).
- **Deferido:** o toggle de formato de coordenada (Decimal/UTM/DMS) — os tres formatos ja funcionam (campos
  + conversoes em `erosionCoordinates.js`); o toggle e so decluttering visual e foi adiado para evitar
  risco de teste sem ganho funcional.
- Testes: `ErosionsView.test.jsx` (card clicavel; Editar via aria-label; payload de save inclui
  `fotosPrincipais`; edicao preserva `fotosPrincipais`), `ErosionFormModal.test.jsx` (navegacao por etapas;
  picker do workspace substitui o campo de links; botao desabilita sem empreendimento; abrir picker lazy),
  `ErosionPhotosPickerModal.test.jsx` (modo controlado `onConfirm` sem `saveErosion`).

## Redesign do Gerenciamento (Admin) (junho/2026)

Refatoracao de UX de `src/features/admin/components/AdminView.jsx` (sem mudanca de backend) seguindo o handoff do design system:

- **Rail lateral agrupado** substitui a fileira de 8 botoes. Tres grupos (`Pessoas e acesso` / `Regras do sistema` / `Sistema`) num `<nav>` esquerdo (`grid lg:grid-cols-[252px_minmax(0,1fr)]`), com cabecalho de secao (titulo + descricao) na coluna de conteudo. Itens de navegacao seguem o padrao de `<button>` de nav do `AppShell` (`aria-current`, focus-visible ring) e o item `Console SQL` aparece travado (lock) para nao-admin.
- **Pendencias de aprovacao em destaque**: badge com a contagem de utilizadores `Pendente` no item Utilizadores + banner amber no topo da secao.
- **Criticidade estruturada** (`CriticalityConfigEditor`, novo): substitui o textarea de JSON cru por faixas C1-C4 com limites encadeados (so o limite superior e editavel) + barra visual (cores via `monitoringColors`) e matriz de pontos T/P/D/S/E/A. O JSON completo continua a fonte de verdade salva (controlled por `value`/`onChange`, preservando descricoes/tipos/`solucoes_por_criticidade`); um `<details>` "Editor avancado (JSON)" mantem o escape. O botao Salvar desabilita quando ha erro de ordenacao das faixas. Campos via `Input` primitive.
- **Retencao** ganha presets (30/60/90/180/365d) via `Button`.
- **Icone novo**: alias `clock` em `AppIcon.jsx` (lucide `Clock`) para o item Retencao.
- **Testes**: `__tests__/CriticalityConfigEditor.test.jsx` (round-trip JSON, encadeamento de faixas, validacao, preservacao de campos nao editados) e `__tests__/AdminView.test.jsx` (rail agrupado, badge/banner de pendencias, troca para o editor).

## Adocao do design handoff em Vistorias (junho/2026)

Programa de adocao do estilo do handoff (kit do Claude Design) nas views, 1 PR por view. Primeira: **Vistorias** (`src/features/inspections/`). Apenas apresentacao — sem mudanca de save/validacao/modelo.

- **Card da lista** (`InspectionsView.jsx`): card clicavel (role=button + Enter/Space) que abre os detalhes; header com **badge de status** (derivado das datas via `getInspectionStatusMeta`), nome do projeto e **periodo humanizado** (`formatInspectionPeriod`); dias com icone `clock`; a caixa de pendencia passa a usar **tower-pills** (chips por torre) em vez de texto com virgulas; rodape discreto (`border-t`, `bg-slate-50`) com resumo de pendencia + acoes em `IconButton` (`ghost`/`dangerGhost`).
- **Barra de filtros**: `Select` de empreendimento + chips de status (Todas/Em andamento/Planejadas/Concluidas) com contagem; substitui o banner de filtro forcado, sincronizando com `forcedProjectFilterId`.
- **Details modal** (`InspectionDetailsModal.jsx`): badge de status + periodo humanizado no card de informacoes; o restante (grid 2-col de torres, caixa de hospedagem `brand-50`, lista de erosoes em cards) **ja estava alinhado**. Preserva o toggle A/B do PDF (Track 1).
- **Wizard / diario** (`InspectionFormWizardModal.jsx`): **ja alinhado** ao kit (grid de torres 10-col, aviso amber de torre reusada, dropdown de hotel com busca/criar, "Detalhar dia", mini-form de erosao). Sem alteracao — o kit foi engenharia-reversa deste codigo.
- Primitivos: `Badge` ganhou tone **`info`** (azul, tokens info-*); aliases `clock`/`more-horizontal`/`calendar-check` no `AppIcon`. Helpers `formatInspectionPeriod`/`getInspectionStatusMeta`/`getInspectionDayCount` em `inspectionWorkflow.js`.
- Testes: `InspectionsView.wizard.test.jsx` ajustado ao novo card; `InspectionDetailsModal.test.jsx` mantido (PDF + feriado + hospedagem).

## Preencher vistoria pelas fotos (outubro/2026)

Primeira entrega do plano "vistoria assistida por EXIF" (mockups aprovados no Claude Design, artefato `N2CL86a8NBSHnXEKiMfd91`). O wizard de vistoria ganha um fluxo que le o EXIF das fotos da campanha **no navegador** (nada e enviado) e propoe o diario.

- **Primitive novo `Checkbox`** (`src/components/ui/Checkbox.jsx`): caixa + rotulo inline, `hint` via `HintText`, sizes `sm`/`md`, `accent-brand-600` e focus ring. Substitui o `<input type="checkbox">` cru nas telas novas; o wizard ainda tem um legado (hotel) a migrar.
- **Modal `CampaignPhotoIntakeModal`** (`src/features/reports/components/`, nascido como `InspectionPhotoAutofillModal` e movido na captacao unica): `Modal size="2xl" icon="camera"`, estados `pick` (Input de pasta com `webkitdirectory` + fallback) -> `analyzing` (progressbar + `Skeleton`, leitura com concorrencia 4) -> `review`. Revisao: 4 tiles de resumo, linha de periodo com `Badge`, painel de **divergencias de legenda** (so o corpo rola; linha em duas linhas: frase + `Select` "Usar torre" + `Button` Confirmar; confirmar tira a linha, cabecalho guarda "N resolvidas · 217 -> 218" com Desfazer; painel some quando nao ha pendencias; texto de ajuda recolhido em `HintText`), avisos informativos recolhidos, cards por dia (chips mono em ordem de visita, `Checkbox` por torre, badges `ok`/`neutral`/`warning`/`danger`, "Ja no diario", "Novo dia", feriado), cards tracejados de **dia sem fotos** (`Select` Motivo do dia + `Checkbox` "Manter o dia no diario"). Rodape: "Aplicar ao diario — N torres em M dias"; com divergencia pendente abre confirmacao inline antes de aplicar.
- **Wizard** (`InspectionFormWizardModal.jsx`): CTA `Card variant="nested"` + `Button secondary` `wand-2` no passo 1 e barra no passo 2 (desabilitados sem empreendimento); modal montado como irmao do painel dentro do portal (`z-[110]`); `syncDays` passa a preservar dias fora dos uteis (sabado com torres) dentro do periodo; picker de torres usa `getProjectTowerList` (torresCoordenadas, inclui alfanumericos) com o portico "0".
- **Motor puro** em `src/utils/photoCampaign/` (`exifMeta.js`, `photoCampaignAnalysis.js`): compartilhado com o import de fotos do workspace (PR3). Regras de produto fixadas pelo usuario: GPS puro entra sempre desmarcado; por torre so o numero; nada some sem confirmacao.
- Testes: `utils/__tests__/exifMeta.test.js`, `utils/photoCampaign/__tests__/photoCampaignAnalysis.test.js`, `components/ui/__tests__/Checkbox.test.jsx`, `reports/components/__tests__/CampaignPhotoIntakeModal.test.jsx`, `InspectionFormWizardModal.photoAutofill.test.jsx`.


## Captacao unica de fotos (outubro/2026)

Terceira entrega do plano "vistoria assistida por EXIF": o modal de revisao do wizard virou componente compartilhado e passou a alimentar tambem o import de fotos do workspace.

- **`CampaignPhotoIntakeModal`** ganhou o bloco **Destinos** (`data-testid="photo-intake-destinations"`): dois `Checkbox` ("Preencher o diario da vistoria", "Enviar fotos para o workspace") cada um com `Select` de alvo; a prop `destinations` controla disponibilidade, travamento (`locked`) e opcoes; sem a prop o bloco nao aparece. O rodape muda com a escolha ("Aplicar ao diario — N torres em M dias", "Enviar N fotos para o workspace", "Aplicar ao diario e enviar N fotos"). `onApply` devolve `filesByKey` (Map chave -> `File`) para o upload acontecer fora do modal.
- **Import do workspace** (`WorkspacesTab`): o `Select` de modo + `Input` de arquivos foi substituido por `Select#rw-import-target` + bloco `rw-import-campaign` (`Button primary` "Selecionar fotos da campanha") e bloco separado `#rw-import-kmz` para o KMZ organizado. Barra de progresso do upload mantida.
- **Aviso de fotos pendentes** (`data-testid="rw-pending-campaign"`, tokens `warning-light`/`warning-border`): aparece quando o wizard entregou fotos e nao ha workspace vinculado a vistoria; botoes "Enviar N foto(s)" (`primary`) e "Descartar" (`ghost`). O card de import abre sozinho nesse caso.
- Lightbox: `MetaRow` "Torre" mostra a origem via `formatTowerSourceLabel` (Etiqueta EXIF, GPS, Pasta...).

### Foto de acesso/contexto (outubro/2026, PR4)

Fotos do acesso degradado ou de contexto (placa, paisagem) ficavam longe da torre e disparavam avisos de divergencia. Agora cada foto tem um **assunto** (`torre` | `acesso` | `contexto`, `report_photos.payload.subject`):

- **Revisao da captacao** (`CampaignPhotoIntakeModal`): botao `ghost sm` **"E acesso"** (icone `route-plan`) em cada linha de divergencia acionavel e em cada aviso informativo, agindo nas fotos daquele aviso; a contagem "N fotos" de cada torre virou botao que expande a **lista de fotos** (`data-testid="photo-autofill-group-photos"`: nome, hora, distancia, badge de conflito) com controle segmentado `Torre | Acesso | Contexto` (`Button size="sm" aria-pressed`) por foto. Toda marcacao re-roda a analise (`analyzePhotoCampaign(..., { subjects })`, ~100 ms) preservando as decisoes por chave; a pilha de "Desfazer" do painel de divergencias passou a cobrir tambem as marcacoes (badge "N fotos marcadas como acesso/contexto"). Chips do grupo ganham `Badge neutral` "N de acesso"; linha de resumo ganha "Fotos de acesso: N". A 3a linha `ACESSO`/`CONTEXTO` da etiqueta do Timestamp Camera marca sozinha (hint da etapa de selecao atualizado). Smell antigo corrigido de passagem: o `useMemo` que vinha depois do `if (!open) return null` subiu para antes do early return.
- **Lightbox** (`PhotoPreviewModal`): linha "Assunto" no card de metadados com o mesmo segmentado (`data-testid="photo-subject-control"`); trocar salva na hora via `onChangeSubject` -> `handleSaveWorkspacePhoto(photo, nextDraft)` (padrao do toggle `.docx`). Card do grid mostra `Badge neutral` "Foto de acesso"/"Foto de contexto".
- Upload da captacao envia `subject` e a legenda padrao "Acesso a torre N" / "Contexto - torre N" (torre segue o nome do arquivo). Backend whitelista o campo em `normalizePhoto` (fora da lista vira `torre`).
- Testes: `photoCampaignAnalysis.test.js` (3a linha, exclusao das regras, overrides, assignments), `buildWorkspacePhotoDrafts.test.js`, `CampaignPhotoIntakeModal.test.jsx` (etiqueta ACESSO, "E acesso" + Desfazer, lista por torre), `PhotoPreviewModal.test.jsx`, `ReportsView.test.jsx` (salvar assunto), `ReportsView.import.test.jsx` (payload), backend `__tests__/integration/reportPhotoSubject.test.js`.

### Corte em lote por torre e retencao dos backups (outubro/2026, PR4)

- **`WorkspacesTab`**: cabecalho de cada grupo de torre no grid (modo agrupado) ganhou `Button ghost sm` **"Cortar rodape (N)"** (icone `crop`, `data-testid="rw-crop-batch-open"`, so com permissao de escrita e handler presente). Abre `Modal size="sm"` "Cortar rodape em lote" (`data-testid="rw-crop-batch-modal"`) com `Input number` da faixa (`#rw-crop-batch-pixels`, default 45, 1..400) e `Checkbox` "Pular fotos ja cortadas (M)" (`#rw-crop-batch-skip`, ligado); o botao de confirmar mostra quantas fotos serao cortadas e chama `handleCropPhotoFooterBatch(photoIds, { pixels, skipCropped })` (`ReportsView`, busy `photo-crop-batch`, substitui as fotos devolvidas e invalida as previews; toast com cortadas/puladas/erros).
- **Lightbox**: o hint do painel de corte passou a dizer "O original fica guardado por N dias (Admin > Retencao); depois disso o corte nao pode mais ser desfeito" (`cropBackupRetentionDays` vindo de `rulesConfig.retencao.backup_corte_dias`).
- **Admin > Retencao**: a secao ganhou o bloco "Backups do corte de rodape" (`data-testid="admin-crop-backup-retention"`, `#admin-crop-backup-days`, presets 7/30/90/365) salvo junto com o prazo da lixeira em `retencao.backup_corte_dias`.
- Backend: `utils/photoFooterCrop.cropPhotoFooterBatch` / `purgeExpiredCropBackups`, `reportPhotoRepository.listWithCropHistoryByWorkspace`, `retentionConfig.getCropBackupRetentionDays`, rotas `crop-footer-batch` e `purge-crop-backups` (retencao automatica via `setImmediate` apos cada corte).
- Testes: backend `photoFooterCrop.test.js` (lote, purge, undo apos purge), `integration/reportPhotoCropBatch.test.js`, `retentionConfig.test.js`; frontend `reportWorkspaceService.test.js`, `WorkspacesTab.cropBatch.test.jsx`, `PhotoPreviewModal.test.jsx` (prazo), `AdminView.test.jsx` (secao Retencao).

### Clima sugerido por dia (outubro/2026, PR4)

- **Revisao da captacao**: depois da analise o modal dispara `fetchDailyWeather` (prop injetavel, default `services/weatherService.js` -> `GET /api/weather/daily`) sem bloquear a tela; estados `loading` (badge "Clima..."), `ready` (badge `info` "Clima: Chuva" no cabecalho do dia e do gap day; `data-testid="photo-autofill-weather"`), `error` (badge `warning` "Clima indisponivel (Open-Meteo)" na linha de resumo) e `unavailable` (sem GPS). Dia expandido ganha `Checkbox size="sm"` "Aplicar clima sugerido: Chuva (chuvisco 6 h, 2 mm)" (id `weather-<data>`), aceito por padrao; desmarcar vira "Clima: Chuva (ignorado)". Linha de resumo mostra "Clima sugerido em N dias" (`summary.climaFilled`). Textos do rodape e do destino "diario" passaram a dizer que o clima entra so onde estiver vazio.
- **Wizard de vistoria**: barra do passo 2 ganhou `Button ghost sm` **"Sugerir clima"** (icone `cloud-check`, estado "Consultando clima..."), que consulta o periodo do diario no centroide das torres dos dias e preenche so os dias com clima vazio (toast "Clima sugerido em N dia(s)"). As opcoes do `Select` de clima sairam para a constante `CLIMA_OPTIONS` (valores inalterados). Texto da barra: "Hospedagem continua manual".
- Backend: `routes/weather.js` + `utils/openMeteo.js` (cache) + `utils/weatherClassify.js`; contrato em `docs/api-backend.md` (Weather).
- Testes: backend `weatherClassify.test.js`, `integration/weatherDaily.test.js`; frontend `services/__tests__/weatherService.test.js`, `photoCampaignAnalysis.test.js` (centroides, indice, aceitar/recusar, merge so em vazio), `CampaignPhotoIntakeModal.test.jsx` (badges, checkbox, gap `chuva`, erro nao bloqueia), `InspectionFormWizardModal.photoAutofill.test.jsx` ("Sugerir clima").
- Testes: `reports/components/__tests__/CampaignPhotoIntakeModal.test.jsx`, `WorkspacesTab.import.test.jsx`, `ReportsView.import.test.jsx` (upload com EXIF, criar vistoria nova, handoff com e sem workspace vinculado), `inspections/.../InspectionFormWizardModal.photoAutofill.test.jsx` (handoff).

## Meio fisico ao longo da linha (dezembro/2026)

Botao **"Meio fisico"** no card do empreendimento (ao lado de "Acessos", so com KML), que abre o `ProjectEnvironmentModal` (`src/features/projects/components/`). E a ilustracao da erodibilidade e da suscetibilidade da linha, com dados do `GET /api/projects/:id/tower-environment` e as erosoes ja carregadas no Dashboard. Somente leitura.

- Primitivos: `Modal` (2xl, icone `mountain`, alias novo no `AppIcon`), `Select` (indicador), `Badge` (cobertura dos dados), `Skeleton` (carregando), `EmptyState` (sem dados e erro com "Tentar de novo"), `Button`.
- **Mapa**: Leaflet com as camadas Topografico e Satelite (Esri; hosts ja liberados na CSP), linha colorida pelo indicador e erosoes como marcadores.
- **Perfil**: componente SVG proprio (`EnvironmentProfileChart`). Mostra a elevacao com os trechos de solo ao fundo, barras por torre e faixas de solo, RUSLE e solapamento, com tooltip nativo (`<title>`).
- **Indicadores**: erodibilidade (K), RUSLE, solapamento de margem e declividade. A logica e pura e testada em `utils/environmentProfile.js`.
- **Cores**: as de SVG e Leaflet ficam em constantes do utilitario (mesmo padrao de `SEGMENT_STYLE` em `accessSegments.js`), nao em classes Tailwind.
- **Risco de erosao (Fase 7, dezembro/2026)**: indicador "Risco de erosao (modelo)", o padrao quando ha risco calculado (`GET /api/projects/:id/tower-risk`; se a busca falhar, o indicador some e o modal segue com os outros). Secao "Torres prioritarias para vistoria": tabela com as 15 torres de maior probabilidade, `Badge` da classe (baixa `ok`, moderada `warning`, alta `danger`, muito alta `critical`), posicao na linha ("top N%") e motivos. O `Button` ghost da torre (icone `map-pin`, `aria-label` "Ver a torre N no mapa") centraliza o mapa nela e rola ate ele. Uma frase resume o modelo ativo e a validacao.
- **Linha no mapa**: `lineSegments` nao liga torres consecutivas a mais de 3 km (ex.: torre "0A" da ARAPCA, na outra ponta da linha, que antes riscava o mapa de lado a lado).

## Risco de erosao de todas as linhas no Dashboard (dezembro/2026)

Card **"Risco de erosao por linha (modelo)"** no Dashboard de monitoramento, antes do mapa de calor: `LineRiskOverview` (`src/features/projects/components/`), dados do `GET /api/tower-risk/overview` (Fase 6 do plano de erosao). Somente leitura.

- Primitivos: `Card` (nested), `Badge` (versao do modelo; classe da torre com os mesmos tons do modal do meio fisico), `Button` (ghost na sigla da linha, com `aria-pressed`, para filtrar; outline "Todas as linhas" para limpar), `Skeleton` (carregando), `EmptyState` (icone `mountain`, risco ainda nao calculado). Erro na rota esconde o card para nao derrubar o Dashboard.
- **Mapa em canvas**: as ~20 mil torres sao desenhadas por uma camada imperativa (`L.canvas` + `L.circleMarker` com tooltip), nao por um `CircleMarker` React por torre; risco alto por cima e com raio maior. Primeiro uso do item "desenho no mapa em canvas" da Fase 9.
- **Cores**: `CLASS_COLORS` de `utils/environmentProfile.js` (as mesmas do modal), aplicadas por `style` em SVG/Leaflet e nas barras de distribuicao por classe.

## Risco dinamico: vistoriar apos evento de chuva (dezembro/2026)

Fase 8 do plano de erosao, dados do `GET /api/tower-risk/rain-alerts`. Somente leitura.

- **Dashboard**: `RainAlertsPanel` dentro do card de risco (`LineRiskOverview`), antes do ranking. Caixa `border-warning-border bg-warning-light` so quando ha alerta; `Badge` por nivel (vistoriar `critical`, atencao `warning`, previsto `info`) e pela classe de risco; `Button` ghost na sigla da linha com `aria-pressed` (mesma selecao do ranking e do mapa). Sem alerta: uma frase em `app-surfaceMuted` com a hora da atualizacao. Open-Meteo fora do ar sem retrato: frase curta. Falha da rota: o painel some e o card segue.
- **Ilustracao do meio fisico**: indicador "Risco dinamico (chuva)" (classes vistoriar, atencao, evento previsto, sem alerta; barra = maior chuva em 3 dias), so quando a linha tem chuva. A nota mostra a data da chuva, que tambem vai para o rodape da figura exportada.
- **Cores**: as quatro classes novas em `CLASS_COLORS` (`utils/environmentProfile.js`), sem hex em classes Tailwind.

## Mapas padronizados (dezembro/2026, Fase 9 do plano de erosao)

- **`components/map/MapBaseLayers`**: catalogo unico de camadas de fundo (Satelite e Topografico da Esri, Relevo do OpenTopoMap, Mapa OSM) com nome, atribuicao e zoom nativo. Substitui os `LayersControl` montados a mao em 7 mapas: formulario e detalhe da erosao, acessos, meio fisico, risco de todas as linhas, mapa de calor do Dashboard e miniatura da foto (esta com uma camada so, sem seletor).
- **`components/map/CooperativeWheelZoom`**: dentro de modais e paginas rolaveis a roda do mouse rola a pagina; Ctrl/Cmd + roda aproxima, com aviso sobre o mapa. Corrige o zoom involuntario ao rolar o formulario de erosao, os acessos e o meio fisico.
- Pendencias da auditoria (ficha tecnica com 18 controles crus, `alert()` no planejador de rota, controles crus na revisao do KML, na lista de erosoes e no mapa de calor): ver a tabela da Fase 9 em `docs/plans/erosao-acessos-geodados.md`.


- Add regression tests for the paginated trash modal (cover page boundaries, empty pages, filter + sort interaction). Existing tests cover `WorkspacesTab.lixeira` but not the modal's pagination edge cases.
- Consider extracting the "status machine button" pattern from `DeliveryUploadModal` into a primitive, as similar step state flows exist in the KMZ import UI.
- Migrar as abas ad-hoc que ainda sobrevivem em outros modulos (ex.: `ReportsView` subtabs internas) para o primitive `Tabs`.
