import { useEffect, useMemo, useRef, useState } from 'react';
import AppIcon from '../../../components/AppIcon';
import { Badge, Button, Card, Checkbox, EmptyState, HintText, Input, Select } from '../../../components/ui';
import IconButton from '../../../components/ui/IconButton';
import Modal from '../../../components/ui/Modal';
import { PhotoCardSkeleton } from '../../../components/ui/Skeleton';
import SearchableSelect from '../../../components/ui/SearchableSelect';
import {
  IMPORT_MODES,
  STEPS,
  buildKmzGenerationProgress,
  buildWorkspacePhotoDraft,
  findTowerCoordinate,
  fmt,
  formatInspectionMonthYear,
  getPhotoCoordinate,
  getTranslatedStatus,
  getWorkspacePhotoStatus,
  groupPhotosByTower,
  isWorkspacePhotoDirty,
  tone,
  triggerUrlDownload,
} from '../utils/reportUtils';
import PhotoPreviewModal from './PhotoPreviewModal';
import CircuitCheckNotice from './CircuitCheckNotice';
import { formatCircuitHint, indexCircuitCheckByPhoto } from '../utils/circuitCheck';
import CampaignPhotoIntakeModal from './CampaignPhotoIntakeModal';
import { toBrDate } from '../../inspections/utils/inspectionWorkflow';
import TrashExpandedModal from './TrashExpandedModal';
import WorkspaceMembersModal from './WorkspaceMembersModal';
import { useOptionalAuth } from '../../../context/AuthContext';

const PAGE_SIZE = 24;

export default function WorkspacesTab({
  // Projetos
  projects,
  projectOptions,
  projectNamesById,
  sortedProjects,
  // Workspaces
  workspaces,
  workspaceCandidates,
  filteredWorkspaceList,
  workspaceSearchQuery,
  setWorkspaceSearchQuery,
  selectedProjectId,
  setSelectedProjectId,
  workspaceImportTargetId,
  setWorkspaceImportTargetId,
  selectedWorkspace,
  selectedWorkspaceProject,
  workspaceTowerOptions,
  // Draft de criacao (desacoplado do selectedProjectId)
  workspaceDraft,
  setWorkspaceDraft,
  // Import
  workspaceImportMode,
  setWorkspaceImportMode,
  pendingFiles,
  setPendingFiles,
  uploadProgress,
  uploadPercent,
  // Curadoria
  workspacePhotos,
  workspacePhotoDrafts,
  setWorkspacePhotoDrafts,
  workspaceMetrics,
  workspaceCurationSummary,
  workspaceAutosave,
  // Torres
  towerFilter,
  setTowerFilter,
  photoCountsByTower,
  towerCurationStatus,
  sortedTowerOptions,
  filteredWorkspacePhotos,
  visibleWorkspacePhotos,
  // Foto preview
  activePreviewPhotoId,
  setActivePreviewPhotoId,
  photoPreviewUrls,
  photoPreviewLoading,
  ensurePhotoPreview,
  // Lixeira
  deletedPhotoIds,
  trashedPhotos,
  // KMZ
  selectedWorkspaceKmzRequest,
  // Busy
  busy,
  // Handlers
  handleCreateWorkspace,
  handleImportWorkspace,
  handleCampaignIntakeApply,
  campaignFeriadosIndex,
  pendingCampaignImport = null,
  onSendPendingCampaign,
  onDiscardPendingCampaign,
  handleSaveWorkspacePhoto,
  handleMovePhotoToTrash,
  handleCropPhotoFooter,
  handleUndoPhotoFooterCrop,
  handleCropPhotoFooterBatch,
  cropBackupRetentionDays = 30,
  onCreateErosionFromPhoto,
  handleRestorePhoto,
  handleRestoreAllTrashedPhotos,
  handleRestoreTowerTrashedPhotos,
  handleRestoreSelectedTrashedPhotos,
  handleHardDeleteSelectedTrashedPhotos,
  handleArchiveOldTrashedPhotos,
  handleArchiveAllTrashedPhotos,
  handleEmptyPhotoTrash,
  retentionDays = 30,
  handleRequestWorkspaceKmz,
  handleDownloadWorkspaceKmz,
  photoSortMode,
  handlePhotoSortModeChange,
  handleManualPhotoReorder,
  handleExportCaptions,
  handleImportCaptions,
  captionsImportSummary,
  circuitCheck = null,
  onDismissCaptionsImportSummary,
  handleTrashWorkspace,
  handleRestoreWorkspace,
  handleHardDeleteWorkspace,
  projectInspections = [],
  inspections = [],
}) {
  // useOptionalAuth em vez de useAuth porque os testes existentes montam
  // o WorkspacesTab sem envolver em AuthProvider. Em runtime o contexto
  // existe e user vem preenchido; em testes de snapshot cai em null
  // (usuario nao-admin e nao-membro — empty state padrao).
  const auth = useOptionalAuth();
  const user = auth?.user || null;
  const isGlobalManager = user?.role === 'admin' || user?.role === 'manager';
  const [membersModalWorkspace, setMembersModalWorkspace] = useState(null);
  const [sidebarKmzOpen, setSidebarKmzOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const inspectionsById = useMemo(
    () => new Map((inspections || []).map((i) => [i.id, i])),
    [inspections],
  );
  const [draggingPhotoId, setDraggingPhotoId] = useState(null);
  const [dragOverPhotoId, setDragOverPhotoId] = useState(null);
  const [confirmEmptyTrash, setConfirmEmptyTrash] = useState(false);
  const [confirmHardDeleteWorkspace, setConfirmHardDeleteWorkspace] = useState(null);
  const [trashExpandedOpen, setTrashExpandedOpen] = useState(false);

  // Um workspace pode ter seu painel de membros aberto quando o requester
  // e admin/manager global OU membro local com role owner/editor. A role
  // local vem no campo currentUserRole, anotado pelo backend em GET / e
  // GET /:id via middleware requireWorkspaceRead.
  const canManageMembers = (workspace) => {
    if (isGlobalManager) return true;
    const localRole = workspace?.currentUserRole;
    return localRole === 'owner' || localRole === 'editor';
  };

  // Permissao de escrita no workspace ativo: gerente global OU owner/editor
  // local. Usado para habilitar/desabilitar acoes destrutivas na lixeira.
  const canWriteSelected = isGlobalManager || (
    selectedWorkspace?.currentUserRole === 'owner'
    || selectedWorkspace?.currentUserRole === 'editor'
  );

  // Conta fotos na lixeira com idade > retentionDays (para badge e banner).
  const oldTrashCount = useMemo(() => {
    if (!Array.isArray(trashedPhotos) || trashedPhotos.length === 0) return 0;
    const threshold = Date.now() - retentionDays * 86_400_000;
    return trashedPhotos.filter((photo) => {
      const ms = new Date(photo?.deletedAt || 0).getTime();
      return Number.isFinite(ms) && ms < threshold;
    }).length;
  }, [trashedPhotos, retentionDays]);
  const [showWorkspaceTrash, setShowWorkspaceTrash] = useState(false);
  const [photoTrashOpen, setPhotoTrashOpen] = useState(false);
  const [captionsSectionOpen, setCaptionsSectionOpen] = useState(false);
  const captionsFileInputRef = useRef(null);

  // Abre o card automaticamente quando ha um novo resumo de importacao para revisar
  useEffect(() => {
    if (captionsImportSummary) setCaptionsSectionOpen(true);
  }, [captionsImportSummary]);
  const [showNumberingPreview, setShowNumberingPreview] = useState(false);
  const [showWorkflowGuide, setShowWorkflowGuide] = useState(false);
  const [setupCreateOpen, setSetupCreateOpen] = useState(!selectedWorkspace);
  const [setupImportOpen, setSetupImportOpen] = useState(false);
  const [campaignIntakeOpen, setCampaignIntakeOpen] = useState(false);
  // Corte do rodape em lote por torre: alvo { label, photoIds, croppedCount } | null.
  const [cropBatchTarget, setCropBatchTarget] = useState(null);
  const [cropBatchPixels, setCropBatchPixels] = useState(45);
  const [cropBatchSkip, setCropBatchSkip] = useState(true);

  // Fotos aguardando do wizard: abre o card de import para o usuario escolher o alvo.
  useEffect(() => {
    if (pendingCampaignImport) setSetupImportOpen(true);
  }, [pendingCampaignImport]);

  // Destinos da captacao em modo workspace: alvo travado; diario opcional com a
  // vistoria vinculada (ou "criar nova pelas fotos") e as demais do projeto.
  const campaignIntakeDestinations = useMemo(() => {
    const target = workspaceCandidates.find((item) => item.id === workspaceImportTargetId)
      || workspaces.find((item) => item.id === workspaceImportTargetId)
      || null;
    const projectId = target?.projectId || selectedWorkspaceProject?.id || '';
    const projectInspectionOptions = (inspections || [])
      .filter((inspection) => String(inspection?.projetoId || '') === String(projectId))
      .sort((a, b) => String(b.dataInicio || '').localeCompare(String(a.dataInicio || '')))
      .map((inspection) => ({
        value: inspection.id,
        label: `${inspection.id} · ${toBrDate(inspection.dataInicio) || 'sem data'}${inspection.dataFim ? ` – ${toBrDate(inspection.dataFim)}` : ''}`,
      }));
    return {
      workspace: {
        available: true,
        enabled: true,
        locked: true,
        options: target ? [{ value: target.id, label: target.nome || target.id }] : [],
        value: target?.id || '',
      },
      diary: {
        available: true,
        enabled: false,
        locked: false,
        options: [{ value: '__new__', label: 'Criar vistoria nova pelas fotos' }, ...projectInspectionOptions],
        value: target?.inspectionId || '__new__',
        hint: target?.inspectionId
          ? `Workspace vinculado a vistoria ${target.inspectionId}. Marcando, os dias e torres das fotos entram no diario dela.`
          : 'Opcional. Sem vistoria para a campanha, a opcao padrao cria uma (periodo e responsavel vindos das fotos e do login) e vincula ao workspace.',
      },
    };
  }, [workspaceCandidates, workspaces, workspaceImportTargetId, selectedWorkspaceProject, inspections]);
  const [showWorkspaceList, setShowWorkspaceList] = useState(!selectedWorkspace);

  const numberingPreview = useMemo(() => {
    const included = visibleWorkspacePhotos.filter((photo) => {
      const draft = workspacePhotoDrafts[photo.id] || buildWorkspacePhotoDraft(photo);
      return Boolean(draft.includeInReport);
    });
    if (included.length === 0) return { entries: [], count: 0 };

    const groupByTower = (photoSortMode || 'tower_asc').startsWith('tower');
    // Usa a mesma ordem/agrupamento ja aplicados no grid (filteredWorkspacePhotos
    // vem ordenado pelo ReportsView) para garantir 1-para-1 com o DOCX.
    const orderedIncluded = filteredWorkspacePhotos.filter((photo) => {
      const draft = workspacePhotoDrafts[photo.id] || buildWorkspacePhotoDraft(photo);
      return Boolean(draft.includeInReport);
    });
    const entries = [];
    let photoIndex = 1;

    if (groupByTower) {
      const grouped = groupPhotosByTower(orderedIncluded, workspacePhotoDrafts);
      for (const group of grouped) {
        entries.push({ type: 'header', label: group.label });
        for (const photo of group.items) {
          const draft = workspacePhotoDrafts[photo.id] || buildWorkspacePhotoDraft(photo);
          const caption = String(draft.caption || '').trim();
          entries.push({ type: 'photo', label: caption ? `Foto ${photoIndex} - ${caption}` : `Foto ${photoIndex}`, index: photoIndex });
          photoIndex++;
        }
      }
    } else {
      for (const photo of orderedIncluded) {
        const draft = workspacePhotoDrafts[photo.id] || buildWorkspacePhotoDraft(photo);
        const caption = String(draft.caption || '').trim();
        entries.push({ type: 'photo', label: caption ? `Foto ${photoIndex} - ${caption}` : `Foto ${photoIndex}`, index: photoIndex });
        photoIndex++;
      }
    }

    return { entries, count: orderedIncluded.length };
  }, [filteredWorkspacePhotos, visibleWorkspacePhotos, workspacePhotoDrafts, photoSortMode]);

  const totalPages = Math.max(1, Math.ceil(filteredWorkspacePhotos.length / PAGE_SIZE));
  const pagedPhotos = filteredWorkspacePhotos.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  // Dispara downloads apenas das fotos efetivamente visiveis na pagina atual.
  useEffect(() => {
    if (typeof ensurePhotoPreview !== 'function') return;
    for (const photo of pagedPhotos) {
      ensurePhotoPreview(photo);
    }
  }, [pagedPhotos, ensurePhotoPreview]);


  const activePreviewPhoto = workspacePhotos.find((p) => p.id === activePreviewPhotoId) || null;
  // Indice na lista ja filtrada/ordenada (mesma ordem da grade) — base da navegacao prev/next.
  const previewIndex = filteredWorkspacePhotos.findIndex((p) => p.id === activePreviewPhotoId);

  // Geolocalizacao da foto ativa para o mini-mapa do lightbox: torre casada por
  // numero no cadastro do empreendimento + ponto GPS da propria foto.
  const activePreviewDraft = activePreviewPhoto
    ? (workspacePhotoDrafts[activePreviewPhoto.id] || buildWorkspacePhotoDraft(activePreviewPhoto))
    : null;
  const activePreviewTowerRef = activePreviewDraft
    ? String(activePreviewDraft.towerId || activePreviewPhoto.towerId || '').trim()
    : '';
  const activePreviewTowerPoint = activePreviewPhoto
    ? findTowerCoordinate(selectedWorkspaceProject, activePreviewTowerRef)
    : null;
  const activePreviewPhotoPoint = activePreviewPhoto ? getPhotoCoordinate(activePreviewPhoto) : null;
  const activePreviewDistanceMeters = activePreviewPhoto
    ? activePreviewPhoto.distanceToTowerM
    : null;
  const circuitCheckByPhoto = useMemo(() => indexCircuitCheckByPhoto(circuitCheck), [circuitCheck]);
  const activePreviewCircuitHint = activePreviewPhoto
    ? formatCircuitHint(circuitCheckByPhoto.get(activePreviewPhoto.id))
    : '';

  // Pre-carrega o blob da foto ativa e dos vizinhos imediatos para que a navegacao
  // prev/next no modal ampliado nao caia em "preview indisponivel" ao cruzar paginas.
  useEffect(() => {
    if (typeof ensurePhotoPreview !== 'function' || !activePreviewPhotoId) return;
    const idx = filteredWorkspacePhotos.findIndex((p) => p.id === activePreviewPhotoId);
    if (idx < 0) return;
    for (const i of [idx - 1, idx, idx + 1]) {
      const neighbor = filteredWorkspacePhotos[i];
      if (neighbor) ensurePhotoPreview(neighbor);
    }
  }, [activePreviewPhotoId, filteredWorkspacePhotos, ensurePhotoPreview]);

  function handleTowerFilterChange(tower) {
    setTowerFilter(tower);
    setCurrentPage(1);
  }

  function handleWorkspaceSelect(workspaceId) {
    setWorkspaceImportTargetId(workspaceId);
    setCurrentPage(1);
    // Scroll para a secao de curadoria
    setTimeout(() => {
      document.getElementById('curadoria-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
  }

  function handlePhotoDragStart(photoId) {
    setDraggingPhotoId(photoId);
  }

  function handlePhotoDragOver(event, photoId) {
    if (!draggingPhotoId) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    if (dragOverPhotoId !== photoId) setDragOverPhotoId(photoId);
  }

  function handlePhotoDragEnd() {
    setDraggingPhotoId(null);
    setDragOverPhotoId(null);
  }

  function handlePhotoDrop(event, targetPhotoId) {
    event.preventDefault();
    const sourceId = draggingPhotoId;
    setDraggingPhotoId(null);
    setDragOverPhotoId(null);
    if (!sourceId || !handleManualPhotoReorder) return;
    if (sourceId === targetPhotoId) return;

    // Ordem atual (filtrada + ordenada no cliente).
    const filteredIds = filteredWorkspacePhotos.map((p) => p.id);
    if (!filteredIds.includes(sourceId)) return;

    // Remove a origem e insere antes do alvo (ou no final se alvo null).
    const withoutSource = filteredIds.filter((id) => id !== sourceId);
    let targetIndex = withoutSource.length;
    if (targetPhotoId) {
      const idx = withoutSource.indexOf(targetPhotoId);
      if (idx >= 0) targetIndex = idx;
    }
    const reorderedFiltered = [
      ...withoutSource.slice(0, targetIndex),
      sourceId,
      ...withoutSource.slice(targetIndex),
    ];

    // Reconstroi a sequencia completa do workspace: fotos fora do filtro
    // mantem posicao relativa; as fotos filtradas assumem a nova ordem.
    const filteredSet = new Set(filteredIds);
    const newFullOrder = [];
    let cursor = 0;
    for (const photo of visibleWorkspacePhotos) {
      if (filteredSet.has(photo.id)) {
        newFullOrder.push(reorderedFiltered[cursor]);
        cursor += 1;
      } else {
        newFullOrder.push(photo.id);
      }
    }

    handleManualPhotoReorder(newFullOrder);
  }

  return (
    <>
      {/* Guia de etapas — colapsavel */}
      <Card variant="nested" className="overflow-hidden">
        <button
          type="button"
          className="w-full flex items-center justify-between text-sm font-bold text-slate-800 hover:text-slate-900 transition-colors"
          onClick={() => setShowWorkflowGuide((v) => !v)}
        >
          <span className="flex items-center gap-2">
            <AppIcon name="info" size={14} className="text-slate-400" />
            Fluxo do Workspace
            <HintText label="Fluxo do workspace">O fluxo guiado substitui a logica dispersa e prepara curadoria, textos, preflight e geracao.</HintText>
          </span>
          <AppIcon name="chevron-right" size={14} className={`text-slate-400 transition-transform duration-200 ${showWorkflowGuide ? 'rotate-90' : ''}`} />
        </button>
        {showWorkflowGuide ? (
          <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6 mt-3">
            {STEPS.map(([label, hint], index) => (
              <div key={label} className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
                <div className="mb-1 flex items-center gap-2 text-2xs font-bold uppercase tracking-wide text-slate-500">
                  <span>Etapa {index + 1}</span>
                  <HintText label={label}>{hint}</HintText>
                </div>
                <strong>{label}</strong>
              </div>
            ))}
          </div>
        ) : null}
      </Card>

      {/* Gerenciamento — Criar + Importar colapsaveis */}
      <Card variant="nested" className="flex flex-col gap-0 overflow-hidden">
        {/* Banner de progresso — sempre visivel quando importando */}
        {busy === 'workspace-import' ? (
          <div className="rounded-xl border border-brand-200 bg-brand-50 px-4 py-3 mb-3">
            <div className="flex items-center justify-between gap-3 text-sm font-medium text-brand-700">
              <span>Enviando arquivos... {uploadProgress.completed}/{uploadProgress.total} ({uploadPercent}%)</span>
            </div>
            {uploadProgress.currentFileName ? (
              <div className="mt-1 truncate text-xs text-brand-600" title={uploadProgress.currentFileName}>
                {uploadProgress.currentFileName}
              </div>
            ) : null}
            <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-brand-100">
              <div
                className="h-full rounded-full bg-brand-500 transition-all duration-300"
                style={{ width: `${uploadPercent}%` }}
              />
            </div>
          </div>
        ) : null}

        {/* Criar Workspace — colapsavel */}
        <div className="border-b border-slate-100">
          <button
            type="button"
            className="w-full flex items-center justify-between py-2.5 text-sm font-bold text-slate-800 hover:text-slate-900 transition-colors"
            onClick={() => setSetupCreateOpen((v) => !v)}
          >
            <span className="flex items-center gap-2">
              <AppIcon name="plus" size={14} className="text-slate-500" />
              Criar Workspace
            </span>
            <AppIcon name="chevron-right" size={14} className={`text-slate-400 transition-transform duration-200 ${setupCreateOpen ? 'rotate-90' : ''}`} />
          </button>
          {setupCreateOpen ? (
            <div className="pb-4">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                <SearchableSelect
                  id="rw-project"
                  label="Empreendimento"
                  hint="Toda inferencia espacial acontece dentro do empreendimento selecionado."
                  value={workspaceDraft.projectId}
                  onChange={(val) => setWorkspaceDraft((prev) => ({ ...prev, projectId: val }))}
                  options={projectOptions}
                  placeholder="Buscar empreendimento..."
                />
                <Input
                  id="rw-name"
                  label="Nome"
                  value={workspaceDraft.nome}
                  onChange={(event) => setWorkspaceDraft((prev) => ({ ...prev, nome: event.target.value }))}
                  placeholder="Ex: RT LT Norte - Abril"
                />
                <Input
                  id="rw-desc"
                  label="Descricao"
                  hint="Os textos-base do empreendimento serao copiados para um rascunho editavel."
                  value={workspaceDraft.descricao}
                  onChange={(event) => setWorkspaceDraft((prev) => ({ ...prev, descricao: event.target.value }))}
                  placeholder="Escopo, periodo ou observacoes"
                />
                <div className="md:col-span-3">
                  <label htmlFor="rw-inspection" className="block text-xs font-medium text-slate-700 mb-1">
                    Vistoria *
                  </label>
                  <Select
                    id="rw-inspection"
                    value={workspaceDraft.inspectionId || ''}
                    onChange={(event) => setWorkspaceDraft((prev) => ({ ...prev, inspectionId: event.target.value }))}
                    disabled={!workspaceDraft.projectId}
                  >
                    <option value="">
                      {workspaceDraft.projectId
                        ? (projectInspections.filter((i) => i.projetoId === workspaceDraft.projectId).length === 0
                          ? 'Nenhuma vistoria cadastrada para este empreendimento'
                          : 'Selecione uma vistoria...')
                        : 'Escolha o empreendimento primeiro'}
                    </option>
                    {projectInspections
                      .filter((inspection) => inspection.projetoId === workspaceDraft.projectId)
                      .sort((a, b) => String(b.dataInicio || '').localeCompare(String(a.dataInicio || '')))
                      .map((inspection) => {
                        const data = inspection.dataInicio ? new Date(inspection.dataInicio).toLocaleDateString('pt-BR') : '';
                        return (
                          <option key={inspection.id} value={inspection.id}>
                            {[inspection.id, data, inspection.responsavel].filter(Boolean).join(' — ')}
                          </option>
                        );
                      })}
                  </Select>
                </div>
                <div className="md:col-span-3 flex justify-end">
                  <Button
                    data-testid="create-workspace-submit"
                    onClick={handleCreateWorkspace}
                    disabled={busy === 'workspace' || !workspaceDraft.inspectionId}
                  >
                    <AppIcon name="plus" />
                    {busy === 'workspace' ? 'Criando...' : 'Criar Workspace'}
                  </Button>
                </div>
              </div>
            </div>
          ) : null}
        </div>

        {/* Fotos vindas do wizard de vistoria aguardando workspace */}
        {pendingCampaignImport ? (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-warning-border bg-warning-light px-4 py-3 mb-2" data-testid="rw-pending-campaign">
            <AppIcon name="camera" size={18} className="text-warning" aria-hidden="true" />
            <div className="flex-1 min-w-[220px]">
              <strong className="block text-sm text-slate-800">
                {pendingCampaignImport.files.length} foto(s) da vistoria {pendingCampaignImport.inspectionId} aguardando envio
              </strong>
              <span className="block text-xs text-slate-600">
                Escolha o workspace alvo abaixo ou crie um novo (o rascunho ja veio preenchido) e envie. As fotos ficam so neste navegador ate o envio.
              </span>
            </div>
            <Button
              variant="primary"
              onClick={() => onSendPendingCampaign?.(workspaceImportTargetId)}
              disabled={busy === 'workspace-import' || !workspaceImportTargetId}
              title={!workspaceImportTargetId ? 'Selecione o workspace alvo primeiro.' : undefined}
            >
              <AppIcon name="upload" />
              Enviar {pendingCampaignImport.files.length} foto(s)
            </Button>
            <Button variant="ghost" size="sm" onClick={() => onDiscardPendingCampaign?.()} disabled={busy === 'workspace-import'}>
              Descartar
            </Button>
          </div>
        ) : null}

        {/* Importar Fotos — colapsavel */}
        <div>
          <button
            type="button"
            className="w-full flex items-center justify-between py-2.5 text-sm font-bold text-slate-800 hover:text-slate-900 transition-colors"
            onClick={() => setSetupImportOpen((v) => !v)}
          >
            <span className="flex items-center gap-2">
              <AppIcon name="upload" size={14} className="text-slate-500" />
              Importar Fotos
              {pendingFiles.length > 0 && (
                <span className="bg-brand-100 text-brand-700 rounded-full px-2 py-0.5 text-xs font-medium">
                  {pendingFiles.length}
                </span>
              )}
            </span>
            <AppIcon name="chevron-right" size={14} className={`text-slate-400 transition-transform duration-200 ${setupImportOpen ? 'rotate-90' : ''}`} />
          </button>
          {setupImportOpen ? (
            <div className="pb-4 flex flex-col gap-4">
              <Select
                id="rw-import-target"
                label="Workspace Alvo"
                hint="A importacao e a curadoria sempre acontecem dentro do workspace selecionado."
                value={workspaceImportTargetId}
                onChange={(event) => setWorkspaceImportTargetId(event.target.value)}
              >
                <option value="">Selecione...</option>
                {workspaceCandidates.map((workspace) => (
                  <option key={workspace.id} value={workspace.id}>{workspace.nome || workspace.id}</option>
                ))}
              </Select>

              {/* Captacao unica: fotos soltas ou subpastas por torre, com EXIF (torre, data, GPS) */}
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-info-border bg-info-light px-4 py-3" data-testid="rw-import-campaign">
                <AppIcon name="camera" size={18} className="text-brand-600" aria-hidden="true" />
                <div className="flex-1 min-w-[220px]">
                  <strong className="block text-sm text-slate-800">Fotos da campanha</strong>
                  <span className="block text-xs text-slate-600">Selecione a pasta (ou as fotos). A etiqueta, a data e o GPS do EXIF identificam torre e dia antes do envio; divergencias de legenda aparecem para conferir.</span>
                </div>
                <Button
                  variant="primary"
                  onClick={() => setCampaignIntakeOpen(true)}
                  disabled={busy === 'workspace-import' || !workspaceImportTargetId || !handleCampaignIntakeApply}
                  title={!workspaceImportTargetId ? 'Selecione o workspace alvo primeiro.' : undefined}
                >
                  <AppIcon name="folder-input" />
                  Selecionar fotos da campanha
                </Button>
              </div>

              {/* KMZ organizado: processado no backend, fluxo proprio */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-[1fr_auto] md:items-end">
                <Input
                  id="rw-import-kmz"
                  label={IMPORT_MODES.organized_kmz.inputLabel}
                  hint={IMPORT_MODES.organized_kmz.hint}
                  type="file"
                  accept={IMPORT_MODES.organized_kmz.accept}
                  onChange={(event) => { setWorkspaceImportMode('organized_kmz'); setPendingFiles(Array.from(event.target.files || [])); }}
                />
                <div className="flex items-center justify-end gap-3">
                  <span className="text-xs text-slate-500">
                    {pendingFiles.length > 0 ? `${pendingFiles.length} arquivo(s) pronto(s).` : 'Nenhum KMZ selecionado.'}
                  </span>
                  <Button
                    variant="outline"
                    onClick={() => handleImportWorkspace({ importSource: 'organized_kmz' })}
                    disabled={busy === 'workspace-import' || !workspaceImportTargetId || pendingFiles.length === 0}
                  >
                    <AppIcon name="file-text" />
                    {busy === 'workspace-import' ? 'Registrando...' : IMPORT_MODES.organized_kmz.buttonLabel}
                  </Button>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </Card>

      {/* Seletor de workspace — compacto quando selecionado, expandivel */}
      <Card variant="nested" className="flex flex-col gap-3">
        {selectedWorkspace && !showWorkspaceList ? (
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <AppIcon name="file-text" size={16} className="text-brand-600 shrink-0" />
              <div className="min-w-0">
                <span className="text-sm font-bold text-slate-800">{selectedWorkspace.nome || selectedWorkspace.id}</span>
                <span className="ml-2 text-xs text-slate-500">{projectNamesById.get(selectedWorkspace.projectId) || ''}</span>
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={() => setShowWorkspaceList(true)}>
              <AppIcon name="chevron-right" size={14} />
              Trocar
            </Button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-end gap-3">
              <div className="flex-1 min-w-48">
                <SearchableSelect
                  id="ws-list-project"
                  label="Filtrar por Empreendimento"
                  value={selectedProjectId}
                  onChange={(val) => setSelectedProjectId(val)}
                  options={[{ value: '', label: 'Todos' }, ...projectOptions]}
                  placeholder="Buscar empreendimento..."
                />
              </div>
              <div className="flex-1 min-w-48">
                <Input
                  id="ws-list-search"
                  label="Buscar Workspace"
                  placeholder="Nome, descricao ou empreendimento..."
                  value={workspaceSearchQuery}
                  onChange={(event) => setWorkspaceSearchQuery(event.target.value)}
                />
              </div>
              <div className="flex items-center gap-3">
                {(selectedProjectId || workspaceSearchQuery) ? (
                  <Button variant="outline" onClick={() => { setSelectedProjectId(''); setWorkspaceSearchQuery(''); }}>
                    <AppIcon name="close" />
                    Limpar
                  </Button>
                ) : null}
                <span className="text-xs text-slate-500">{filteredWorkspaceList.length} de {workspaces.length}</span>
                {selectedWorkspace ? (
                  <Button variant="outline" size="sm" onClick={() => setShowWorkspaceList(false)}>
                    <AppIcon name="close" size={12} />
                  </Button>
                ) : null}
              </div>
            </div>

            {workspaces.length === 0 ? (
              <EmptyState icon="file-text" title="Nenhum workspace criado" description="Crie um workspace usando o formulario acima." />
            ) : filteredWorkspaceList.filter((w) => !w.deletedAt).length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-6 text-sm text-slate-500 text-center">
                {!isGlobalManager && workspaces.filter((w) => !w.deletedAt).length === 0 ? (
                  <>
                    <div className="font-medium text-slate-700 mb-1">
                      Voce ainda nao foi adicionado a nenhum workspace.
                    </div>
                    <div>
                      Peca a um administrador ou dono de workspace para te incluir como membro.
                    </div>
                  </>
                ) : (
                  'Nenhum workspace encontrado com o filtro atual.'
                )}
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {filteredWorkspaceList.filter((w) => !w.deletedAt).map((workspace) => (
                  <article key={workspace.id} className={`rounded-xl border p-3 transition-colors ${workspace.id === workspaceImportTargetId ? 'border-brand-300 bg-brand-50' : 'border-slate-200 bg-white hover:border-slate-300'}`}>
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <strong className="text-sm text-slate-800">{workspace.nome || workspace.id}</strong>
                          <span className={`rounded-full px-2 py-0.5 text-2xs font-medium ${tone(workspace.status)}`}>
                            {getTranslatedStatus(workspace.status)}
                          </span>
                        </div>
                        <p
                          className="mt-0.5 mb-0 text-xs text-slate-500 truncate"
                          title={workspace.updatedAt ? `Editado em ${fmt(workspace.updatedAt)}` : undefined}
                        >
                          {projectNamesById.get(workspace.projectId) || workspace.projectId || '-'} • {(() => {
                            if (!workspace.inspectionId) return 'Sem vistoria';
                            const insp = inspectionsById.get(workspace.inspectionId);
                            const label = formatInspectionMonthYear(insp?.dataInicio);
                            return label ? `Vistoria: ${label}` : 'Sem vistoria';
                          })()}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <Button
                          variant={workspace.id === workspaceImportTargetId ? 'primary' : 'outline'}
                          size="sm"
                          onClick={() => { handleWorkspaceSelect(workspace.id); setShowWorkspaceList(false); }}
                        >
                          {workspace.id === workspaceImportTargetId ? 'Selecionado' : 'Selecionar'}
                        </Button>
                        {canManageMembers(workspace) && (
                          <button
                            type="button"
                            className="flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 hover:bg-slate-50 hover:text-slate-700"
                            aria-label="Gerenciar membros"
                            title="Gerenciar membros"
                            onClick={() => setMembersModalWorkspace(workspace)}
                          >
                            <AppIcon name="users" size={14} />
                          </button>
                        )}
                        <button
                          type="button"
                          className="flex h-7 w-7 items-center justify-center rounded-md border border-red-200 bg-white text-red-400 hover:bg-red-50 disabled:opacity-40"
                          aria-label="Mover para lixeira"
                          onClick={() => handleTrashWorkspace(workspace)}
                          disabled={busy === `workspace-trash:${workspace.id}`}
                        >
                          <AppIcon name="trash-2" size={14} />
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </>
        )}
      </Card>

      {/* Curadoria */}
      <Card variant="nested" className="flex flex-col gap-4" id="curadoria-section">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-800">
            <span>Curadoria do Workspace</span>
            <HintText label="Curadoria do workspace">Edite legenda, torre e inclusao da foto usando o workspace alvo atual.</HintText>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500">
              {selectedWorkspace
                ? `${selectedWorkspace.nome || selectedWorkspace.id} • ${workspaceMetrics.total} foto(s)`
                : 'Selecione um workspace para comecar a curadoria.'}
            </span>
            {selectedWorkspace ? (
              <span className={`rounded-full px-2 py-1 text-xs ${tone(workspaceAutosave.status)}`}>
                {workspaceAutosave.status === 'saving' ? 'Salvando...' : null}
                {workspaceAutosave.status === 'pending' ? 'Pendente' : null}
                {workspaceAutosave.status === 'saved' ? `Salvo ${fmt(workspaceAutosave.savedAt)}` : null}
                {workspaceAutosave.status === 'error' ? 'Erro no autosave' : null}
                {workspaceAutosave.status === 'idle' ? 'Autosave inativo' : null}
              </span>
            ) : null}
          </div>
        </div>

        {/* Erros de autosave/KMZ */}
        {selectedWorkspace && workspaceAutosave.status === 'error' ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {workspaceAutosave.error || 'Erro ao autosalvar rascunho do workspace.'}
          </div>
        ) : null}
        {selectedWorkspaceKmzRequest?.lastError ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {selectedWorkspaceKmzRequest.lastError}
          </div>
        ) : null}

        {selectedWorkspace ? (
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[280px_minmax(0,1fr)]">
            {/* Sidebar de curadoria */}
            <aside className="flex h-fit flex-col gap-3 xl:sticky xl:top-4">
              {/* Info + Resumo (unificados) */}
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex items-center justify-between mb-2">
                  <p className="m-0 text-2xs font-bold uppercase tracking-[0.18em] text-slate-500">Workspace Ativo</p>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-2xs font-semibold text-slate-600">
                    {workspaceCurationSummary.completionPercent}% curado
                  </span>
                </div>
                <p className="mt-0 mb-1 text-sm font-bold text-slate-800">{selectedWorkspace.nome || selectedWorkspace.id}</p>
                <p className="m-0 mb-1 text-xs text-slate-400">{selectedWorkspace.id}</p>
                {selectedWorkspace.inspectionId ? (
                  (() => {
                    const inspection = inspectionsById.get(selectedWorkspace.inspectionId);
                    const label = inspection
                      ? [inspection.id, inspection.dataInicio ? new Date(inspection.dataInicio).toLocaleDateString('pt-BR') : ''].filter(Boolean).join(' — ')
                      : selectedWorkspace.inspectionId;
                    return (
                      <p
                        className="m-0 mb-3 inline-flex items-center gap-1 rounded bg-brand-50 px-1.5 py-0.5 text-2xs font-semibold text-brand-700"
                        data-testid="workspace-inspection-badge"
                      >
                        <AppIcon name="map-pin" size={10} /> Vistoria: {label}
                      </p>
                    );
                  })()
                ) : (
                  <p className="m-0 mb-3 inline-flex items-center gap-1 rounded bg-amber-50 px-1.5 py-0.5 text-2xs font-semibold text-amber-700">
                    <AppIcon name="alert-triangle" size={10} /> Sem vistoria vinculada
                  </p>
                )}
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                    style={{ width: `${workspaceCurationSummary.completionPercent}%` }}
                  />
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-2">
                    <strong className="text-slate-800">{workspaceMetrics.total}</strong>
                    <p className="mt-1 mb-0 text-slate-500">Fotos</p>
                  </div>
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-2">
                    <strong className="text-emerald-700">{workspaceCurationSummary.curated}</strong>
                    <p className="mt-1 mb-0 text-emerald-700">Curadas</p>
                  </div>
                  <div className="rounded-lg border border-amber-200 bg-amber-50 px-2 py-2">
                    <strong className="text-amber-700">{workspaceCurationSummary.pending}</strong>
                    <p className="mt-1 mb-0 text-amber-700">Pendentes</p>
                  </div>
                  <div className="rounded-lg border border-brand-200 bg-brand-50 px-2 py-2">
                    <strong className="text-brand-700">{workspaceMetrics.included}</strong>
                    <p className="mt-1 mb-0 text-brand-700">No relatorio</p>
                  </div>
                </div>
                {(workspaceMetrics.missingCaption > 0 || workspaceMetrics.missingTower > 0) ? (
                  <p className="mt-3 mb-0 text-xs text-amber-600">
                    {workspaceMetrics.missingCaption > 0 ? `${workspaceMetrics.missingCaption} sem legenda` : null}
                    {workspaceMetrics.missingCaption > 0 && workspaceMetrics.missingTower > 0 ? ' • ' : null}
                    {workspaceMetrics.missingTower > 0 ? `${workspaceMetrics.missingTower} sem torre` : null}
                  </p>
                ) : null}
              </div>

              {/* KMZ */}
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <p className="m-0 mb-2 text-2xs font-bold uppercase tracking-[0.18em] text-slate-500">KMZ</p>
                <div className="flex flex-col gap-2">
                  <Button
                    variant="outline"
                    onClick={handleRequestWorkspaceKmz}
                    disabled={busy === 'workspace-kmz' || !selectedWorkspace}
                  >
                    <AppIcon name="file-text" />
                    {busy === 'workspace-kmz' ? 'Enfileirando KMZ...' : 'Gerar KMZ com Fotos'}
                  </Button>
                  {(() => {
                    const kmzProgress = buildKmzGenerationProgress(selectedWorkspaceKmzRequest || {});
                    if (!kmzProgress.active) return null;
                    return (
                      <div className="rounded-lg border border-brand-200 bg-brand-50 px-3 py-2">
                        <div className="text-xs font-medium text-brand-700">{kmzProgress.label}</div>
                        <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-brand-100">
                          <div
                            className={`h-full rounded-full bg-brand-500 transition-all duration-300 ${kmzProgress.indeterminate ? 'w-full animate-pulse' : ''}`}
                            style={kmzProgress.indeterminate ? undefined : { width: `${kmzProgress.percent}%` }}
                          />
                        </div>
                      </div>
                    );
                  })()}
                  {selectedWorkspaceKmzRequest?.outputKmzMediaId ? (
                    <Button
                      variant="outline"
                      onClick={() => handleDownloadWorkspaceKmz(selectedWorkspaceKmzRequest)}
                      disabled={busy === `download:${selectedWorkspaceKmzRequest.outputKmzMediaId}`}
                    >
                      <AppIcon name="download" />
                      {busy === `download:${selectedWorkspaceKmzRequest.outputKmzMediaId}` ? 'Baixando...' : 'Baixar KMZ'}
                    </Button>
                  ) : null}
                </div>
              </div>

              <CircuitCheckNotice check={circuitCheck} />

              {/* Torres */}
              <div className="rounded-xl border border-slate-200 bg-white p-3">
                <p className="m-0 mb-2 text-2xs font-bold uppercase tracking-[0.18em] text-slate-500">Torres</p>
                <div className="flex flex-col gap-1 max-h-52 overflow-y-auto">
                  <button
                    type="button"
                    className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${!towerFilter ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-50'}`}
                    onClick={() => handleTowerFilterChange('')}
                  >
                    <span>Todas</span>
                    <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-2xs font-semibold text-slate-600">{visibleWorkspacePhotos.length}</span>
                  </button>
                  {(photoCountsByTower.__none__ || 0) > 0 && (
                    <button
                      type="button"
                      className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${towerFilter === '__none__' ? 'bg-brand-50 text-brand-700' : 'text-slate-600 hover:bg-slate-50'}`}
                      onClick={() => handleTowerFilterChange('__none__')}
                    >
                      <span className="italic">Sem torre</span>
                      <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-2xs font-semibold text-amber-700">{photoCountsByTower.__none__}</span>
                    </button>
                  )}
                  {sortedTowerOptions.map((tower) => {
                    const isActive = towerFilter === tower;
                    const isComplete = towerCurationStatus[tower];
                    return (
                      <button
                        key={tower}
                        type="button"
                        className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                          isActive
                            ? 'bg-brand-50 text-brand-700'
                            : isComplete
                              ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                              : 'text-slate-600 hover:bg-slate-50'
                        }`}
                        onClick={() => handleTowerFilterChange(tower)}
                      >
                        <span className="flex items-center gap-1">
                          {isComplete && <AppIcon name="check" size={12} className="text-emerald-500" />}
                          Torre {tower}
                        </span>
                        <span className={`rounded-full px-1.5 py-0.5 text-2xs font-semibold ${
                          isComplete ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'
                        }`}>{photoCountsByTower[tower] || 0}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Legendas em lote — card colapsavel */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 overflow-hidden transition-all duration-200">
                <button
                  type="button"
                  className="w-full flex items-center justify-between px-3 py-2.5 text-left hover:bg-slate-100 transition-colors"
                  onClick={() => setCaptionsSectionOpen((v) => !v)}
                  aria-expanded={captionsSectionOpen}
                  aria-controls="captions-batch-body"
                >
                  <span className="flex items-center gap-2 text-sm font-semibold text-slate-700">
                    <AppIcon name="file-text" size={14} className="text-slate-500" />
                    Legendas em lote
                    {visibleWorkspacePhotos.length > 0 && (
                      <span className="bg-slate-200 text-slate-700 rounded-full px-2 py-0.5 text-xs font-medium">
                        {visibleWorkspacePhotos.length}
                      </span>
                    )}
                  </span>
                  <span className="flex items-center gap-2">
                    {captionsImportSummary?.erros?.length > 0 && (
                      <span className="bg-rose-500 w-1.5 h-1.5 rounded-full" aria-label="erros de importacao" />
                    )}
                    <AppIcon
                      name="chevron-right"
                      size={14}
                      className={`text-slate-400 transition-transform duration-200 ${captionsSectionOpen ? 'rotate-90' : ''}`}
                    />
                  </span>
                </button>
                {captionsSectionOpen ? (
                  <div id="captions-batch-body" className="px-3 pb-3">
                    <p className="m-0 pt-2 text-2xs text-slate-500">
                      Edite o arquivo exportado e reimporte para aplicar legendas em lote. Apenas a coluna <b>Legenda</b> e aplicada.
                    </p>

                    <div className="mt-3">
                      <p className="m-0 mb-1.5 text-2xs font-bold uppercase tracking-wide text-slate-400">Exportar</p>
                      <div className="flex gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleExportCaptions('csv')}
                          disabled={visibleWorkspacePhotos.length === 0 || busy === 'import-captions'}
                        >
                          <AppIcon name="download" />
                          CSV
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleExportCaptions('md')}
                          disabled={visibleWorkspacePhotos.length === 0 || busy === 'import-captions'}
                          title="Tabela Markdown — formato ideal para revisar legendas em uma LLM"
                        >
                          <AppIcon name="download" />
                          Markdown
                        </Button>
                      </div>
                    </div>

                    <div className="mt-3">
                      <p className="m-0 mb-1.5 text-2xs font-bold uppercase tracking-wide text-slate-400">Importar</p>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => captionsFileInputRef.current?.click()}
                        disabled={busy === 'import-captions'}
                        aria-busy={busy === 'import-captions'}
                      >
                        <AppIcon name={busy === 'import-captions' ? 'refresh-cw' : 'upload'} />
                        {busy === 'import-captions' ? 'Importando...' : 'Escolher arquivo .csv ou .md'}
                      </Button>
                      <input
                        ref={captionsFileInputRef}
                        type="file"
                        accept=".csv,.md,.markdown,.txt,text/csv,text/markdown,text/plain"
                        hidden
                        aria-label="Importar legendas"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file && typeof handleImportCaptions === 'function') {
                            handleImportCaptions(file);
                          }
                          e.target.value = '';
                        }}
                      />
                    </div>

                    {captionsImportSummary ? (
                      <div
                        role="status"
                        aria-live="polite"
                        className={`mt-3 relative rounded-lg border p-2.5 text-xs ${
                          captionsImportSummary.erros?.length > 0
                            ? 'border-rose-200 bg-rose-50 text-rose-900'
                            : captionsImportSummary.atualizadas > 0
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                              : 'border-amber-200 bg-amber-50 text-amber-900'
                        }`}
                      >
                        <button
                          type="button"
                          className="absolute top-1 right-1 text-slate-400 hover:text-slate-600 text-base leading-none px-1"
                          onClick={() => onDismissCaptionsImportSummary?.()}
                          aria-label="Fechar resumo da importacao"
                        >
                          ×
                        </button>
                        <p className="m-0 mb-0.5 text-2xs font-bold uppercase tracking-wide opacity-70">Ultima importacao</p>
                        <p className="m-0 font-semibold flex items-center gap-1.5">
                          <AppIcon
                            name={
                              captionsImportSummary.erros?.length > 0
                                ? 'alert-triangle'
                                : captionsImportSummary.atualizadas > 0
                                  ? 'check-circle'
                                  : 'info'
                            }
                            size={14}
                          />
                          {captionsImportSummary.atualizadas} atualizada{captionsImportSummary.atualizadas === 1 ? '' : 's'}
                        </p>
                        <p className="m-0 mt-0.5 text-2xs opacity-80">
                          {captionsImportSummary.inalteradas} inalterada{captionsImportSummary.inalteradas === 1 ? '' : 's'}
                          {' · '}
                          {captionsImportSummary.ignoradas?.length || 0} ignorada{(captionsImportSummary.ignoradas?.length || 0) === 1 ? '' : 's'}
                          {' · '}
                          {captionsImportSummary.erros?.length || 0} com erro
                        </p>
                        {captionsImportSummary.erros?.length > 0 ? (
                          <details className="mt-1.5">
                            <summary className="cursor-pointer text-2xs font-semibold">Ver erros</summary>
                            <ul className="mt-1 list-disc pl-4 text-2xs space-y-0.5">
                              {captionsImportSummary.erros.slice(0, 10).map((err) => (
                                <li key={err.id}>
                                  <code className="font-mono">{err.id}</code>: {String(err.message || '').slice(0, 80)}
                                </li>
                              ))}
                            </ul>
                          </details>
                        ) : null}
                        {captionsImportSummary.ignoradas?.length > 0 ? (
                          <details className="mt-1.5">
                            <summary className="cursor-pointer text-2xs font-semibold">Ver IDs ignorados</summary>
                            <ul className="mt-1 list-disc pl-4 text-2xs space-y-0.5 max-h-24 overflow-auto">
                              {captionsImportSummary.ignoradas.slice(0, 10).map((id) => (
                                <li key={id}><code className="font-mono">{id}</code></li>
                              ))}
                              {captionsImportSummary.ignoradas.length > 10 ? (
                                <li className="opacity-70">... +{captionsImportSummary.ignoradas.length - 10}</li>
                              ) : null}
                            </ul>
                          </details>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
              {/* Lixeira de fotos — no sidebar */}
              <div className="border-t border-slate-200 pt-3 mt-1">
                <div className="rounded-xl border border-slate-200 bg-slate-50 overflow-hidden transition-all duration-200">
                  <button
                    type="button"
                    className="w-full flex items-center justify-between px-3 py-2.5 text-left hover:bg-slate-100 transition-colors"
                    onClick={() => setPhotoTrashOpen((v) => !v)}
                  >
                    <span className="flex items-center gap-2 text-sm font-semibold text-slate-700">
                      <AppIcon name="trash-2" size={14} className="text-slate-500" />
                      Lixeira
                      {trashedPhotos.length > 0 && (
                        <span className="bg-rose-100 text-rose-700 rounded-full px-2 py-0.5 text-xs font-medium">
                          {trashedPhotos.length}
                        </span>
                      )}
                      {oldTrashCount > 0 && (
                        <span
                          data-testid="sidebar-old-trash-badge"
                          className="bg-amber-100 text-amber-700 rounded-full px-2 py-0.5 text-2xs font-medium"
                          title={`${oldTrashCount} foto(s) na lixeira ha mais de ${retentionDays} dias`}
                        >
                          {oldTrashCount} antigas
                        </span>
                      )}
                    </span>
                    <AppIcon
                      name="chevron-right"
                      size={14}
                      className={`text-slate-400 transition-transform duration-200 ${photoTrashOpen ? 'rotate-90' : ''}`}
                    />
                  </button>
                  {photoTrashOpen ? (
                    trashedPhotos.length === 0 ? (
                      <div className="pb-3">
                        <EmptyState icon="trash-2" title="Lixeira vazia" description="Fotos removidas aparecerao aqui." className="py-4" />
                      </div>
                    ) : (
                      <div className="px-3 pb-3">
                        <div className="flex flex-col gap-3 mt-2 max-h-[50vh] overflow-y-auto pr-1" data-testid="trash-grouped">
                          {groupPhotosByTower(trashedPhotos, {}).map((group) => {
                            const towerKey = group.items[0]?.towerId || '__none__';
                            const restoringTower = busy === `restore-tower:${towerKey}`;
                            return (
                              <div
                                key={group.label}
                                className="flex flex-col gap-1.5"
                                data-testid={`trash-group-${towerKey}`}
                              >
                                <div className="flex items-center justify-between px-0.5">
                                  <span className="text-2xs font-semibold uppercase tracking-wide text-slate-500">
                                    {group.label} · {group.items.length}
                                  </span>
                                  <button
                                    type="button"
                                    aria-label={`Restaurar todas de ${group.label}`}
                                    onClick={() => handleRestoreTowerTrashedPhotos(group.items)}
                                    disabled={restoringTower}
                                    className="shrink-0 inline-flex items-center justify-center h-5 w-5 rounded text-slate-500 hover:text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                                  >
                                    <AppIcon name="undo" size={10} />
                                  </button>
                                </div>
                                {group.items.map((photo) => {
                                  const previewUrl = photoPreviewUrls[photo.id];
                                  const deletedDate = photo.deletedAt ? new Date(photo.deletedAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
                                  return (
                                    <div key={photo.id} className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 p-1.5">
                                      <div className="h-10 w-10 shrink-0 rounded bg-slate-200 overflow-hidden">
                                        {previewUrl ? (
                                          <img src={previewUrl} alt="" className="h-full w-full object-cover opacity-60" />
                                        ) : (
                                          <div className="h-full w-full flex items-center justify-center">
                                            <AppIcon name="image" size={14} className="text-slate-300" />
                                          </div>
                                        )}
                                      </div>
                                      <div className="min-w-0 flex-1">
                                        <p className="text-xs text-slate-600 truncate m-0">{photo.caption || photo.relativePath || photo.id}</p>
                                        {deletedDate && <p className="text-2xs text-rose-400 m-0">{deletedDate}</p>}
                                      </div>
                                      <IconButton
                                        variant="outline"
                                        size="sm"
                                        aria-label="Restaurar foto"
                                        onClick={() => handleRestorePhoto(photo)}
                                        disabled={busy === `photo-restore:${photo.id}`}
                                        className="shrink-0"
                                      >
                                        <AppIcon name="undo" size={12} />
                                      </IconButton>
                                    </div>
                                  );
                                })}
                              </div>
                            );
                          })}
                        </div>
                        <div className="flex flex-col gap-1.5 mt-2 pt-2 border-t border-slate-200">
                          <Button
                            variant="outline"
                            size="sm"
                            className="w-full justify-center"
                            onClick={() => setTrashExpandedOpen(true)}
                            data-testid="trash-expand-button"
                          >
                            <AppIcon name="search" size={14} />
                            Expandir lixeira
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            className="w-full justify-center"
                            onClick={handleRestoreAllTrashedPhotos}
                            disabled={busy === 'restore-all-photos'}
                          >
                            <AppIcon name="reset" size={14} />
                            {busy === 'restore-all-photos' ? 'Restaurando...' : 'Restaurar todas'}
                          </Button>
                          <Button
                            size="sm"
                            className="w-full justify-center bg-rose-600 hover:bg-rose-700 text-white border-0"
                            onClick={() => setConfirmEmptyTrash(true)}
                            disabled={busy === 'empty-trash'}
                          >
                            <AppIcon name="trash" size={14} className="text-white" />
                            {busy === 'empty-trash' ? 'Esvaziando...' : `Esvaziar (${trashedPhotos.length})`}
                          </Button>
                        </div>
                      </div>
                    )
                  ) : null}
                </div>
              </div>
            </aside>

            {/* Area principal de fotos */}
            <div className="flex min-w-0 flex-col gap-3">
              {/* Status bar */}
              <div className="rounded-xl border border-slate-200 bg-gradient-to-r from-slate-50 to-white p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded-full bg-slate-100 px-2 py-1 text-slate-600">{workspaceCurationSummary.reviewed} revisadas</span>
                    <span className="rounded-full bg-emerald-100 px-2 py-1 text-emerald-700">{workspaceCurationSummary.curated} aptas</span>
                    <span className="rounded-full bg-amber-100 px-2 py-1 text-amber-700">{workspaceCurationSummary.pending} pendentes</span>
                    <span className="rounded-full bg-brand-100 px-2 py-1 text-brand-700">{workspaceMetrics.included} no DOCX</span>
                    {towerFilter && (
                      <button
                        type="button"
                        className="rounded-full bg-brand-100 px-2 py-1 text-brand-700 hover:bg-brand-200 transition-colors"
                        onClick={() => handleTowerFilterChange('')}
                      >
                        {towerFilter === '__none__' ? 'Sem torre' : `Torre ${towerFilter}`} ({filteredWorkspacePhotos.length}) ✕
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <label htmlFor="workspace-photo-sort" className="text-2xs font-medium text-slate-500 whitespace-nowrap">Ordenar:</label>
                    <select
                      id="workspace-photo-sort"
                      className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 focus:border-brand-400 focus:outline-none focus:ring-1 focus:ring-brand-400"
                      value={photoSortMode || 'tower_asc'}
                      onChange={(e) => handlePhotoSortModeChange(e.target.value)}
                      disabled={busy === 'reorder'}
                    >
                      <option value="tower_asc">Torre (A-Z)</option>
                      <option value="tower_desc">Torre (Z-A)</option>
                      <option value="capture_date_asc">Data (antiga primeiro)</option>
                      <option value="capture_date_desc">Data (recente primeiro)</option>
                      <option value="sort_order_asc">Manual (arrastar)</option>
                      <option value="caption_asc">Legenda (A-Z)</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Preview de numeracao */}
              {numberingPreview.count > 0 ? (
                <div className="rounded-xl border border-slate-200 bg-slate-50">
                  <button
                    type="button"
                    className="flex w-full items-center justify-between px-3 py-2.5 text-xs font-medium text-slate-600 hover:bg-slate-100 rounded-xl transition-colors"
                    onClick={() => setShowNumberingPreview((prev) => !prev)}
                  >
                    <span>Preview da numeracao no DOCX ({numberingPreview.count} foto{numberingPreview.count !== 1 ? 's' : ''})</span>
                    <AppIcon name={showNumberingPreview ? 'chevron-up' : 'chevron-down'} size={14} />
                  </button>
                  {showNumberingPreview ? (
                    <div className="border-t border-slate-200 px-3 py-2 max-h-64 overflow-y-auto">
                      <ol className="m-0 p-0 list-none flex flex-col gap-0.5">
                        {numberingPreview.entries.map((entry, i) => (
                          entry.type === 'header' ? (
                            <li key={`h-${i}`} className="text-2xs font-bold uppercase tracking-wide text-slate-500 mt-2 first:mt-0">{entry.label}</li>
                          ) : (
                            <li key={`p-${entry.index}`} className="text-xs text-slate-600 pl-2">{entry.label}</li>
                          )
                        ))}
                      </ol>
                    </div>
                  ) : null}
                </div>
              ) : null}


              {/* Grid de fotos */}
              {busy === 'workspace-import' && visibleWorkspacePhotos.length === 0 ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                  {Array.from({ length: 6 }).map((_, i) => <PhotoCardSkeleton key={i} />)}
                </div>
              ) : visibleWorkspacePhotos.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-10 text-center">
                  <AppIcon name="upload" size={32} className="text-slate-300" />
                  <div>
                    <p className="m-0 text-sm font-medium text-slate-600">Nenhuma foto neste workspace</p>
                    <p className="mt-1 m-0 text-xs text-slate-400">Use a secao de importacao acima para adicionar fotos.</p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => document.getElementById('rw-import-target')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
                  >
                    <AppIcon name="upload" />
                    Ir para importacao
                  </Button>
                </div>
              ) : (
                <>
                  {(() => {
                    const groupByTower = (photoSortMode || 'tower_asc').startsWith('tower');
                    const renderPhotoCard = (photo) => {
                      const draft = workspacePhotoDrafts[photo.id] || buildWorkspacePhotoDraft(photo);
                      const dirty = isWorkspacePhotoDirty(photo, draft);
                      const currentStatus = getWorkspacePhotoStatus(photo, draft);
                      const towerOptions = draft.towerId && !workspaceTowerOptions.includes(draft.towerId)
                        ? [draft.towerId, ...workspaceTowerOptions]
                        : workspaceTowerOptions;
                      const previewUrl = photoPreviewUrls[photo.id];
                      const previewLoading = Boolean(photoPreviewLoading[photo.id]);
                      const isDragging = draggingPhotoId === photo.id;
                      const isDragTarget = dragOverPhotoId === photo.id && draggingPhotoId && draggingPhotoId !== photo.id;

                      return (
                        <article
                          key={photo.id}
                          draggable
                          onDragStart={() => handlePhotoDragStart(photo.id)}
                          onDragOver={(event) => handlePhotoDragOver(event, photo.id)}
                          onDrop={(event) => handlePhotoDrop(event, photo.id)}
                          onDragEnd={handlePhotoDragEnd}
                          className={`rounded-xl border bg-white shadow-sm overflow-hidden transition ${
                            isDragging ? 'opacity-50' : ''
                          } ${isDragTarget ? 'border-brand-500 ring-2 ring-brand-300' : 'border-slate-200'}`}
                        >
                          {/* Thumbnail com acoes sobrepostas */}
                          <div className="relative bg-slate-100">
                            {previewUrl ? (
                              <button
                                type="button"
                                className="block w-full"
                                onClick={() => setActivePreviewPhotoId(photo.id)}
                                title="Abrir preview"
                              >
                                <img
                                  src={previewUrl}
                                  alt={draft.caption || photo.id}
                                  className="aspect-[4/3] w-full object-cover transition-transform duration-200 hover:scale-105"
                                  loading="lazy"
                                />
                              </button>
                            ) : (
                              <div className="flex aspect-[4/3] w-full items-center justify-center text-xs text-slate-500">
                                {previewLoading ? 'Carregando...' : 'Miniatura indisponivel'}
                              </div>
                            )}
                            {/* Acoes sobre thumbnail */}
                            <div className="absolute top-2 right-2 flex gap-1">
                              <IconButton
                                variant="outline"
                                size="sm"
                                aria-label="Visualizar foto"
                                onClick={() => setActivePreviewPhotoId(photo.id)}
                                className="bg-white/90 backdrop-blur-sm shadow-sm"
                              >
                                <AppIcon name="details" size={14} />
                              </IconButton>
                              <IconButton
                                variant="outline"
                                size="sm"
                                aria-label="Mover para lixeira"
                                onClick={() => handleMovePhotoToTrash(photo.id)}
                                className="bg-white/90 backdrop-blur-sm shadow-sm"
                              >
                                <AppIcon name="trash" size={14} />
                              </IconButton>
                            </div>
                            {/* Badge de status */}
                            <div className="absolute bottom-2 left-2 flex gap-1">
                              <span className={`rounded-full px-2 py-0.5 text-2xs font-medium ${tone(currentStatus)}`}>
                                {getTranslatedStatus(currentStatus)}
                              </span>
                              {dirty ? (
                                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-2xs font-medium text-amber-700">Alterado</span>
                              ) : null}
                            </div>
                          </div>

                          {/* Campos de curadoria */}
                          <div className="p-3 flex flex-col gap-3">
                            {photo.subject && photo.subject !== 'torre' ? (
                              <Badge tone="neutral">{photo.subject === 'acesso' ? 'Foto de acesso' : 'Foto de contexto'}</Badge>
                            ) : null}
                            <Input
                              id={`rw-photo-caption-${photo.id}`}
                              label="Legenda"
                              value={draft.caption}
                              onChange={(event) => setWorkspacePhotoDrafts((prev) => ({
                                ...prev,
                                [photo.id]: {
                                  ...(prev[photo.id] || buildWorkspacePhotoDraft(photo)),
                                  caption: event.target.value,
                                },
                              }))}
                              placeholder="Descreva a foto"
                            />
                            <div className="flex gap-2 items-end">
                              <div className="flex-1">
                                <Select
                                  id={`rw-photo-tower-${photo.id}`}
                                  label="Torre"
                                  value={draft.towerId}
                                  onChange={(event) => setWorkspacePhotoDrafts((prev) => ({
                                    ...prev,
                                    [photo.id]: {
                                      ...(prev[photo.id] || buildWorkspacePhotoDraft(photo)),
                                      towerId: event.target.value,
                                    },
                                  }))}
                                >
                                  <option value="">Pendente</option>
                                  {towerOptions.map((towerId) => (
                                    <option key={towerId} value={towerId}>{towerId}</option>
                                  ))}
                                </Select>
                              </div>
                              <label htmlFor={`rw-photo-include-${photo.id}`} className="flex cursor-pointer items-center gap-1.5 pb-2 text-xs font-medium text-slate-600 shrink-0">
                                <input
                                  id={`rw-photo-include-${photo.id}`}
                                  type="checkbox"
                                  className="h-4 w-4 shrink-0 accent-brand-600"
                                  checked={Boolean(draft.includeInReport)}
                                  onChange={(event) => setWorkspacePhotoDrafts((prev) => ({
                                    ...prev,
                                    [photo.id]: {
                                      ...(prev[photo.id] || buildWorkspacePhotoDraft(photo)),
                                      includeInReport: event.target.checked,
                                    },
                                  }))}
                                />
                                No DOCX
                              </label>
                            </div>
                          </div>
                        </article>
                      );
                    };

                    // Um unico container grid estavel: os headers de torre
                    // ocupam a linha inteira via col-span-full, e os articles
                    // ficam como filhos diretos. Assim a reconciliacao por
                    // photo.id preserva o DOM do card mesmo quando a torre da
                    // foto muda e ela migra de grupo.
                    const items = [];
                    if (groupByTower) {
                      const groups = groupPhotosByTower(pagedPhotos, workspacePhotoDrafts);
                      for (const group of groups) {
                        const canBatchCrop = canWriteSelected && typeof handleCropPhotoFooterBatch === 'function' && group.items.length > 0;
                        items.push(
                          <div
                            key={`h:${group.label}`}
                            className="col-span-full flex flex-wrap items-center gap-2 text-2xs font-bold uppercase tracking-wide text-slate-500 pt-1"
                          >
                            <span>{group.label} ({group.items.length})</span>
                            {canBatchCrop ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="normal-case tracking-normal"
                                data-testid="rw-crop-batch-open"
                                disabled={busy === 'photo-crop-batch'}
                                title="Corta a ultima linha da marca d'agua de todas as fotos desta torre"
                                onClick={() => {
                                  setCropBatchPixels(45);
                                  setCropBatchSkip(true);
                                  setCropBatchTarget({
                                    label: group.label,
                                    photoIds: group.items.map((photo) => photo.id),
                                    croppedCount: group.items.filter((photo) => Array.isArray(photo.cropHistory) && photo.cropHistory.length > 0).length,
                                  });
                                }}
                              >
                                <AppIcon name="crop" />
                                Cortar rodape ({group.items.length})
                              </Button>
                            ) : null}
                          </div>,
                        );
                        for (const photo of group.items) items.push(renderPhotoCard(photo));
                      }
                    } else {
                      for (const photo of pagedPhotos) items.push(renderPhotoCard(photo));
                    }

                    return (
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                        {items}
                      </div>
                    );
                  })()}

                  {/* Paginacao */}
                  {totalPages > 1 ? (
                    <div className="flex items-center justify-center gap-3 pt-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                        disabled={currentPage === 1}
                      >
                        <AppIcon name="chevron-left" />
                        Anterior
                      </Button>
                      <span className="text-xs text-slate-500">Pagina {currentPage} de {totalPages}</span>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                        disabled={currentPage === totalPages}
                      >
                        Proxima
                        <AppIcon name="chevron-right" />
                      </Button>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          </div>
        ) : (
          <EmptyState
            icon="file-text"
            title="Nenhum workspace selecionado"
            description="Selecione um workspace na lista acima ou crie um novo."
            action={
              <Button variant="outline" size="sm" onClick={() => setShowWorkspaceList(true)}>
                <AppIcon name="details" /> Ver workspaces
              </Button>
            }
          />
        )}
      </Card>

      {/* Lixeira de workspaces */}
      {workspaces.some((w) => w.deletedAt) ? (
        <Card variant="flat" className="bg-slate-50 mt-1">
          <button
            type="button"
            className="flex items-center gap-2 text-xs text-slate-500 hover:text-slate-700"
            onClick={() => setShowWorkspaceTrash((v) => !v)}
          >
            <AppIcon name="trash-2" size={12} />
            Lixeira de workspaces ({workspaces.filter((w) => w.deletedAt).length})
            <AppIcon name="chevron-right" size={12} className={`transition-transform ${showWorkspaceTrash ? 'rotate-90' : ''}`} />
          </button>
          {showWorkspaceTrash ? (
            <div className="mt-2 flex flex-col gap-2">
              {workspaces.filter((w) => w.deletedAt).map((workspace) => (
                <div key={workspace.id} className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3">
                  <div>
                    <span className="text-sm font-medium text-slate-700">{workspace.nome || workspace.id}</span>
                    <p className="mt-0.5 mb-0 text-xs text-red-400">Na lixeira • {projectNamesById.get(workspace.projectId) || '-'}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleRestoreWorkspace(workspace)}
                      disabled={busy === `workspace-restore:${workspace.id}`}
                    >
                      <AppIcon name="undo" size={14} />
                      Restaurar
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="border-red-300 text-red-500 hover:bg-red-50"
                      onClick={() => setConfirmHardDeleteWorkspace(workspace)}
                      disabled={busy === `workspace-delete:${workspace.id}`}
                    >
                      <AppIcon name="trash-2" size={14} />
                      Excluir
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          ) : null}
        </Card>
      ) : null}

      {/* Modal confirmacao exclusao definitiva de workspace */}
      <Modal
        open={Boolean(confirmHardDeleteWorkspace)}
        onClose={() => setConfirmHardDeleteWorkspace(null)}
        title="Excluir workspace definitivamente"
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setConfirmHardDeleteWorkspace(null)}>
              <AppIcon name="close" /> Cancelar
            </Button>
            <Button
              className="bg-red-500 hover:bg-red-600 text-white border-red-500"
              onClick={() => {
                handleHardDeleteWorkspace(confirmHardDeleteWorkspace);
                setConfirmHardDeleteWorkspace(null);
              }}
              disabled={busy === `workspace-delete:${confirmHardDeleteWorkspace?.id}`}
            >
              <AppIcon name="trash-2" />
              Excluir definitivamente
            </Button>
          </>
        }
      >
        <p className="m-0 text-sm text-slate-700">
          Deseja excluir permanentemente o workspace{' '}
          <strong>{confirmHardDeleteWorkspace?.nome || confirmHardDeleteWorkspace?.id}</strong>?
          Essa acao nao pode ser desfeita.
        </p>
      </Modal>

      {/* Modal de confirmacao de esvaziamento da lixeira */}
      <Modal
        open={confirmEmptyTrash}
        onClose={() => setConfirmEmptyTrash(false)}
        title="Esvaziar lixeira"
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setConfirmEmptyTrash(false)}>
              <AppIcon name="close" /> Cancelar
            </Button>
            <Button
              className="bg-rose-600 hover:bg-rose-700 text-white border-0"
              onClick={() => { setConfirmEmptyTrash(false); handleEmptyPhotoTrash(); }}
              disabled={busy === 'empty-trash'}
            >
              <AppIcon name="trash" className="text-white" />
              Apagar definitivamente
            </Button>
          </>
        }
      >
        <p className="m-0 text-sm text-slate-700">
          Tem certeza que deseja apagar <strong>{trashedPhotos.length} foto(s)</strong> permanentemente?
          Essa acao nao pode ser desfeita.
        </p>
      </Modal>

      {/* Modal de preview */}
      <Modal
        open={Boolean(cropBatchTarget)}
        onClose={() => setCropBatchTarget(null)}
        size="sm"
        icon="crop"
        title="Cortar rodape em lote"
        subtitle={cropBatchTarget ? `${cropBatchTarget.label} · ${cropBatchTarget.photoIds.length} foto(s)` : ''}
        footer={(
          <>
            <Button variant="outline" onClick={() => setCropBatchTarget(null)} disabled={busy === 'photo-crop-batch'}>Cancelar</Button>
            <Button
              variant="primary"
              data-testid="rw-crop-batch-confirm"
              disabled={busy === 'photo-crop-batch' || !Number.isInteger(Number(cropBatchPixels)) || Number(cropBatchPixels) < 1 || Number(cropBatchPixels) > 400}
              onClick={async () => {
                const target = cropBatchTarget;
                if (!target) return;
                const toCrop = cropBatchSkip ? target.photoIds.length - target.croppedCount : target.photoIds.length;
                if (toCrop <= 0) { setCropBatchTarget(null); return; }
                await handleCropPhotoFooterBatch?.(target.photoIds, { pixels: Number(cropBatchPixels), skipCropped: cropBatchSkip });
                setCropBatchTarget(null);
              }}
            >
              <AppIcon name="crop" />
              {cropBatchTarget
                ? `Cortar ${cropBatchSkip ? Math.max(0, cropBatchTarget.photoIds.length - cropBatchTarget.croppedCount) : cropBatchTarget.photoIds.length} foto(s)`
                : 'Cortar'}
            </Button>
          </>
        )}
      >
        {cropBatchTarget ? (
          <div className="flex flex-col gap-3" data-testid="rw-crop-batch-modal">
            <p className="m-0 text-sm text-slate-600">
              Remove a faixa inferior (ultima linha da marca d'agua do Timestamp Camera) de todas as fotos desta torre.
              O original de cada foto fica guardado por {cropBackupRetentionDays} dias; nesse prazo o corte pode ser desfeito foto a foto no lightbox.
            </p>
            <Input
              id="rw-crop-batch-pixels"
              label="Faixa a remover (px)"
              type="number"
              min="1"
              max="400"
              fullWidth={false}
              className="w-32"
              value={cropBatchPixels}
              onChange={(event) => setCropBatchPixels(event.target.value === '' ? '' : Number(event.target.value))}
              hint="45 px = 1 linha em fotos 1920x1080; 90 px = 2 linhas."
            />
            <Checkbox
              id="rw-crop-batch-skip"
              label={`Pular fotos ja cortadas${cropBatchTarget.croppedCount ? ` (${cropBatchTarget.croppedCount})` : ''}`}
              checked={cropBatchSkip}
              onChange={(event) => setCropBatchSkip(event.target.checked)}
            />
          </div>
        ) : null}
      </Modal>

      {campaignIntakeOpen ? (
      <CampaignPhotoIntakeModal
          open
          mode="workspace"
          project={selectedWorkspaceProject}
          currentForm={null}
          feriadosIndex={campaignFeriadosIndex}
          destinations={campaignIntakeDestinations}
          onCancel={() => setCampaignIntakeOpen(false)}
          onApply={(payload) => {
            setCampaignIntakeOpen(false);
            handleCampaignIntakeApply?.(payload, { workspaceId: workspaceImportTargetId });
          }}
        />
      ) : null}

      <PhotoPreviewModal
        photo={activePreviewPhoto}
        circuitHint={activePreviewCircuitHint}
        previewUrl={photoPreviewUrls[activePreviewPhoto?.id]}
        draft={workspacePhotoDrafts[activePreviewPhoto?.id] || buildWorkspacePhotoDraft(activePreviewPhoto || {})}
        busy={busy}
        index={previewIndex}
        total={filteredWorkspacePhotos.length}
        onPrev={previewIndex > 0 ? () => {
          const target = previewIndex - 1;
          setActivePreviewPhotoId(filteredWorkspacePhotos[target].id);
          setCurrentPage(Math.floor(target / PAGE_SIZE) + 1);
        } : undefined}
        onNext={previewIndex >= 0 && previewIndex < filteredWorkspacePhotos.length - 1 ? () => {
          const target = previewIndex + 1;
          setActivePreviewPhotoId(filteredWorkspacePhotos[target].id);
          setCurrentPage(Math.floor(target / PAGE_SIZE) + 1);
        } : undefined}
        onClose={() => setActivePreviewPhotoId('')}
        onChangeCaption={(value) => {
          if (!activePreviewPhoto) return;
          setWorkspacePhotoDrafts((prev) => ({
            ...prev,
            [activePreviewPhoto.id]: {
              ...(prev[activePreviewPhoto.id] || buildWorkspacePhotoDraft(activePreviewPhoto)),
              caption: value,
            },
          }));
        }}
        onSave={() => activePreviewPhoto && handleSaveWorkspacePhoto(activePreviewPhoto)}
        onToggleInclude={(next) => {
          if (!activePreviewPhoto) return;
          const base = workspacePhotoDrafts[activePreviewPhoto.id] || buildWorkspacePhotoDraft(activePreviewPhoto);
          const nextDraft = { ...base, includeInReport: next };
          setWorkspacePhotoDrafts((prev) => ({ ...prev, [activePreviewPhoto.id]: nextDraft }));
          // Passa o rascunho explicito para evitar leitura defasada do estado.
          handleSaveWorkspacePhoto(activePreviewPhoto, nextDraft);
        }}
        onChangeSubject={(next) => {
          if (!activePreviewPhoto) return;
          const base = workspacePhotoDrafts[activePreviewPhoto.id] || buildWorkspacePhotoDraft(activePreviewPhoto);
          const nextDraft = { ...base, subject: next };
          setWorkspacePhotoDrafts((prev) => ({ ...prev, [activePreviewPhoto.id]: nextDraft }));
          handleSaveWorkspacePhoto(activePreviewPhoto, nextDraft);
        }}
        onDownload={(p) => {
          const url = photoPreviewUrls[p?.id];
          if (url) triggerUrlDownload(`${p.id}.jpg`, url);
        }}
        onTrash={(p) => p && handleMovePhotoToTrash(p.id)}
        onCropFooter={handleCropPhotoFooter ? (p, band) => p && handleCropPhotoFooter(p.id, band) : undefined}
        onUndoCrop={handleUndoPhotoFooterCrop ? (p) => p && handleUndoPhotoFooterCrop(p.id) : undefined}
        cropBackupRetentionDays={cropBackupRetentionDays}
        onCreateErosion={(p, choice) => p && onCreateErosionFromPhoto?.(p, choice)}
        towerPoint={activePreviewTowerPoint}
        photoPoint={activePreviewPhotoPoint}
        towerLabel={activePreviewTowerRef}
        distanceMeters={activePreviewDistanceMeters}
        projectId={selectedWorkspace?.projectId || ''}
      />

      {/* Modal de gestao de membros do workspace. Renderizado condicionalmente
          para evitar montar useToast/useEffect em cenarios de teste que
          nao envolvem ToastProvider ou AuthProvider no tree. */}
      {membersModalWorkspace && (
        <WorkspaceMembersModal
          open
          onClose={() => setMembersModalWorkspace(null)}
          workspaceId={membersModalWorkspace.id}
          workspaceName={membersModalWorkspace.nome || membersModalWorkspace.id}
          canManage={canManageMembers(membersModalWorkspace)}
        />
      )}

      <TrashExpandedModal
        open={trashExpandedOpen}
        onClose={() => setTrashExpandedOpen(false)}
        trashedPhotos={trashedPhotos}
        photoPreviewUrls={photoPreviewUrls}
        ensurePhotoPreview={ensurePhotoPreview}
        busy={busy}
        handleRestorePhoto={handleRestorePhoto}
        handleRestoreSelectedTrashedPhotos={handleRestoreSelectedTrashedPhotos}
        handleHardDeleteSelectedTrashedPhotos={handleHardDeleteSelectedTrashedPhotos}
        handleArchiveOldTrashedPhotos={handleArchiveOldTrashedPhotos}
        handleArchiveAllTrashedPhotos={handleArchiveAllTrashedPhotos}
        handleEmptyPhotoTrash={handleEmptyPhotoTrash}
        retentionDays={retentionDays}
        canWrite={canWriteSelected}
      />
    </>
  );
}
