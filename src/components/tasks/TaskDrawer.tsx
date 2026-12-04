import { useEffect, useRef, useState } from 'react'
import {
  toast,
  Button,
  Label,
  Checkbox,
  Separator,
  Select,
  ListBox,
} from '@heroui/react'
import LexicalEditor from '@/components/tasks/LexicalEditor'
import StatusSelect from '@/components/tasks/StatusSelect'
import TaskCommentsModal from '@/components/tasks/TaskCommentsModal'
import SubtaskDateConflictModal from '@/components/tasks/SubtaskDateConflictModal'
import PosVendaDrawerSection from '@/components/tasks/PosVendaDrawerSection'
import {
  detectSubtaskConflict,
  extendParentToFitSubtask,
  fitSubtaskIntoParent,
  type SubtaskDateConflict,
} from '@/utils/subtaskDates'
import DateInput from '@/components/ui/DateInput'
import { useTaskComments } from '@/hooks/useTaskComments'
import { useProjectMembers } from '@/hooks/useProjectMembers'
import { notifyAssigneesByEmail } from '@/lib/api/email'
import { userColor } from '@/utils/colors'
import { CATEGORY_SUGGESTIONS, categoryColors } from '@/utils/categories'
import { formatDateTime, todayIso } from '@/utils/format'
import {
  PRIORITY_LABELS,
  TASK_PRIORITIES,
  resolveStatusesByProjectId,
} from '@/utils/status'
import type { SerializedEditorState } from 'lexical'
import type { KanbanStatusConfig, Project, ProjectFolder, Task, TaskPriority, TaskStatus, Json } from '@/types/database'

interface TaskDrawerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  task: Task | null
  projectId: string | null
  projects: Project[]
  folders?: ProjectFolder[]
  statuses?: KanbanStatusConfig[]
  /** Sinal do workspace para abrir o chat direto (badge nas listagens). */
  autoOpenChatKey?: string | null
  creator: {
    currentUserId: string
    createTask: (input: {
      title: string
      project_id: string
      parent_id?: string | null
      assigned_to?: string | null
      assignees?: string[] | null
      status?: TaskStatus
      start_date?: string | null
      due_date?: string | null
      description?: Json | null
      tags?: string[] | null
      categories?: string[] | null
    }) => Promise<Task>
    updateTask: (args: { id: string; patch: Partial<Task> }) => Promise<unknown>
    deleteTask: (id: string) => Promise<unknown>
    moveTaskStatus: (args: { id: string; status: TaskStatus }) => Promise<unknown>
    childrenOf: (id: string) => Task[]
    /** Tarefa pelo id — usada p/ achar o PAI de uma subtarefa aberta no drawer. */
    taskById?: (id: string) => Task | undefined
    refreshTasks?: () => void
  }
}

const EMPTY_DESCRIPTION: SerializedEditorState = {
  root: {
    type: 'root',
    format: '',
    indent: 0,
    version: 1,
    children: [],
    direction: 'ltr',
  },
}

/** Deep clone de JSON Lexical (evita compartilhar o template entre tarefas). */
function cloneDesc(
  src: SerializedEditorState | null | undefined,
): SerializedEditorState {
  try {
    if (src && Object.keys(src).length > 0) {
      return JSON.parse(JSON.stringify(src)) as SerializedEditorState
    }
  } catch {
    // cai no template vazio abaixo
  }
  return JSON.parse(JSON.stringify(EMPTY_DESCRIPTION)) as SerializedEditorState
}

/** Descrição da tarefa pronta para draft/editor (sempre clone novo). */
function taskDesc(task: Task | null): SerializedEditorState {
  const raw = task?.description as unknown
  // Legado/dado externo pode vir como string pura: converte para Lexical em
  // vez de entregar ao editor (que falharia no parse e abriria vazio).
  if (typeof raw === 'string') {
    const t = raw.trim()
    return t
      ? (buildSimpleLexicalJson(t) as unknown as SerializedEditorState)
      : cloneDesc(null)
  }
  return cloneDesc(raw as SerializedEditorState | null)
}

function extractDescriptionText(description: unknown): string {
  if (!description) return ''
  if (typeof description === 'string') return description
  try {
    const root = (description as { root?: { children?: unknown[] } })?.root
    if (!root) return ''
    const texts: string[] = []
    function traverse(node: unknown) {
      if (!node || typeof node !== 'object') return
      const n = node as { text?: string; children?: unknown[] }
      if (n.text) texts.push(n.text)
      if (Array.isArray(n.children)) {
        n.children.forEach(traverse)
      }
    }
    traverse(root)
    return texts.join(' ').trim()
  } catch {
    return ''
  }
}

function buildSimpleLexicalJson(text: string): Json {
  return {
    root: {
      type: 'root',
      format: '',
      indent: 0,
      version: 1,
      children: [
        {
          type: 'paragraph',
          format: '',
          indent: 0,
          version: 1,
          children: [
            {
              type: 'text',
              text,
              format: 0,
              detail: 0,
              mode: 'normal',
              style: '',
              version: 1,
            },
          ],
          direction: 'ltr',
        },
      ],
      direction: 'ltr',
    },
  } as unknown as Json
}

export default function TaskDrawer({
  open,
  onOpenChange,
  task: initialTask,
  projectId,
  projects,
  folders = [],
  statuses,
  creator,
  autoOpenChatKey,
}: TaskDrawerProps) {
  // ATENÇÃO: o LexicalComposer lê `initialValue` SOMENTE no mount. Como o
  // drawer monta uma única vez por abertura e o `useEffect` de sincronia roda
  // DEPOIS do primeiro render, inicializar estes estados com vazio fazia o
  // editor nascer vazio mesmo com descrição salva — e o Salvamento seguinte
  // sobrescrevia o conteúdo bom com vazio. Por isso os inicializadores lazy
  // abaixo partem de `initialTask` (valor do primeiro mount).
  const [currentTask, setCurrentTask] = useState<Task | null>(initialTask ?? null)
  const [titleDraft, setTitleDraft] = useState(() => initialTask?.title ?? '')
  // NOTA: o conteúdo vivo da descrição mora em `descriptionDraftRef` (ref,
  // sem re-render). Um `setState` por tecla aqui re-renderizava o drawer
  // inteiro a cada caractere e travava a digitação — o estado nunca era lido
  // em render, então foi removido.
  // Valor inicial congelado no momento da abertura/troca de tarefa: é o que
  // alimenta o Lexical (que só lê `initialValue` no mount). Nunca passar o
  // draft vivo aqui, senão a troca pai <-> subtarefa monta o editor stale.
  const [editorInitial, setEditorInitial] =
    useState<SerializedEditorState>(() => taskDesc(initialTask ?? null))
  
  // New subtask inputs: criação SOMENTE explícita (botão ou Enter).
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('')
  const [newSubtaskDesc, setNewSubtaskDesc] = useState('')
  const [newSubtaskDue, setNewSubtaskDue] = useState('')
  // Trava contra duplo Enter/clique rápido (evita subtarefa duplicada).
  const subtaskCommittingRef = useRef(false)
  const newSubtaskTitleRef = useRef<HTMLInputElement>(null)

  const [newComment, setNewComment] = useState('')
  const [tagInput, setTagInput] = useState('')
  const [categoryInput, setCategoryInput] = useState('')
  const [createProjectId, setCreateProjectId] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [showChat, setShowChat] = useState(false)
  // Conflito de datas (subtarefa fora da janela do pai) aguardando decisão.
  const [dateConflict, setDateConflict] = useState<SubtaskDateConflict | null>(null)
  const [conflictBusy, setConflictBusy] = useState(false)
  const pendingSubtaskRef = useRef<{
    title: string
    description: string
    start_date: string | null
    due_date: string | null
  } | null>(null)
  // EDIÇÃO de datas de subtarefa existente aguardando decisão no modal:
  // 'staged' = subtarefa aberta no drawer (salva com Salvar/Fechar);
  // 'inline' = DateInput da lista de subtarefas do pai (salva na hora).
  const pendingDateEditRef = useRef<{
    taskId: string
    parentId: string
    apply: 'staged' | 'inline'
    start: string | null
    due: string | null
  } | null>(null)

  // Badge nas listagens: abre o chat direto (o chat acompanha currentTask).
  useEffect(() => {
    if (autoOpenChatKey) setShowChat(true)
  }, [autoOpenChatKey])
  const [saving, setSaving] = useState(false)
  const [manualSaving, setManualSaving] = useState(false)
  const isNew = !currentTask?.id

  const commentScrollRef = useRef<HTMLDivElement>(null)
  const comments = useTaskComments(currentTask?.id ?? null)
  const { members } = useProjectMembers(projectId)

  // SEM autosave: tudo é rascunho local até um dos 3 gatilhos explícitos
  // (Salvar, criar subtarefa, Fechar). Sem timers e sem writes por tecla —
  // por isso o foco nunca mais é roubado no meio da digitação.
  const loadedTaskIdRef = useRef<string | null>(initialTask?.id ?? null)
  const currentTaskRef = useRef<Task | null>(null)
  currentTaskRef.current = currentTask
  // Espelho mutável do conteúdo do editor. Inicializado uma única vez (o
  // efeito de troca de tarefa ressincroniza); nunca via setState por tecla.
  const descriptionDraftRef = useRef<SerializedEditorState | null>(null)
  if (descriptionDraftRef.current === null) {
    descriptionDraftRef.current = taskDesc(initialTask ?? null)
  }
  // Título espelhado em ref: Fechar/Salvar precisam do valor mais recente
  // mesmo quando a última edição (descrição) não re-renderizou o drawer.
  const titleDraftRef = useRef(initialTask?.title ?? '')
  // Snapshot do último estado CONFIRMADO (abertura/troca/save): serve para
  // detectar mudança de status e rotear pelo moveTaskStatus (cascata
  // pai <-> subtarefas, regra do PRD §6).
  const savedSnapshotRef = useRef<{ status: TaskStatus } | null>(
    initialTask ? { status: initialTask.status } : null,
  )
  // Rascunho sujo? (ref = verdade para closures sem re-render; estado =
  // indicador visual "Não salvo" no header.)
  const dirtyRef = useRef(false)
  const [isDirty, setIsDirty] = useState(false)
  function markDirty() {
    dirtyRef.current = true
    setIsDirty(true)
  }
  function clearDirty() {
    dirtyRef.current = false
    setIsDirty(false)
  }

  // Sincroniza drafts APENAS quando troca o id da tarefa aberta. O efeito
  // antigo observava o objeto `currentTask` inteiro, então cada save otimista
  // (que cria um novo objeto) resetava o draft e matava a digitação em voo.
  useEffect(() => {
    const nextId = initialTask?.id ?? null
    if (nextId === loadedTaskIdRef.current) return
    loadedTaskIdRef.current = nextId
    // Troca de tarefa: descarta o rascunho local (quem navegou já salvou).
    clearDirty()
    // Conflito de datas não sobrevive à troca/fechamento do drawer.
    pendingSubtaskRef.current = null
    pendingDateEditRef.current = null
    setDateConflict(null)
    setConflictBusy(false)
    setCurrentTask(initialTask ?? null)
    if (!initialTask) {
      setTitleDraft('')
      titleDraftRef.current = ''
      savedSnapshotRef.current = null
      const empty = cloneDesc(null)
      descriptionDraftRef.current = empty
      setEditorInitial(empty)
      clearSubtaskDraft()
      setNewComment('')
      setTagInput('')
      setCategoryInput('')
      setCreateProjectId(projectId ?? projects[0]?.id ?? null)
      return
    }
    setTitleDraft(initialTask.title)
    titleDraftRef.current = initialTask.title
    const json = taskDesc(initialTask)
    descriptionDraftRef.current = json
    setEditorInitial(json)
    clearSubtaskDraft()
    savedSnapshotRef.current = { status: initialTask.status }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTask?.id])

  // Mantém o projeto default do modo "nova tarefa" sem resetar drafts.
  useEffect(() => {
    if (!currentTask) {
      setCreateProjectId(projectId ?? projects[0]?.id ?? null)
    }
  }, [projectId, projects, currentTask])

  useEffect(() => {
    if (!comments.comments.length) return
    commentScrollRef.current?.scrollTo({
      top: commentScrollRef.current.scrollHeight,
    })
  }, [comments.comments.length])

  // Sem autosave, não há pendência para despachar no unmount: todo fechar
  // passa por handleCloseWithSave, que salva antes de desmontar.

  /**
   * SEM autosave: acumula a alteração no rascunho local. Nada de network
   * aqui — o write acontece só em Salvar, criar subtarefa ou Fechar.
   */
  function commitTaskPatch(patch: Partial<Task>, taskId?: string) {
    const target = currentTaskRef.current
    const id = taskId ?? target?.id
    if (!id) return
    if (!taskId || taskId === target?.id) {
      setCurrentTask((prev) => (prev ? { ...prev, ...patch } : null))
    }
    markDirty()
  }

  /**
   * Write único com o rascunho mais recente. Só é chamado pelos 3 gatilhos
   * explícitos (Salvar, criar subtarefa, Fechar). Retorna true se salvou
   * (ou se não havia nada sujo), false se falhou.
   */
  async function saveDraft(options?: { silent?: boolean }): Promise<boolean> {
    const target = currentTaskRef.current
    if (!target?.id) return true
    if (!dirtyRef.current) return true
    const title = titleDraftRef.current.trim()
    if (!title) {
      if (!options?.silent) toast.danger('Dê um título para a tarefa antes de salvar.')
      return false
    }
    const staged = currentTaskRef.current
    const nextStatus = staged?.status ?? target.status
    setSaving(true)
    try {
      const description =
        descriptionDraftRef.current as unknown as Task['description']
      await creator.updateTask({
        id: target.id,
        patch: {
          title,
          description,
          status: nextStatus,
          priority: staged?.priority,
          start_date: staged?.start_date ?? null,
          due_date: staged?.due_date ?? null,
          estimated_hours: staged?.estimated_hours ?? null,
          tags: staged?.tags ?? [],
          categories: staged?.categories ?? [],
          assignees: staged?.assignees ?? [],
          assigned_to: staged?.assigned_to ?? null,
        },
      })
      // Status mudou? Roteia pelo moveTaskStatus para preservar a regra do
      // PRD §6 (cascata pai <-> subtarefas + limpeza de lembretes).
      if (savedSnapshotRef.current && nextStatus !== savedSnapshotRef.current.status) {
        try {
          await creator.moveTaskStatus({ id: target.id, status: nextStatus })
        } catch (error) {
          toast.danger('Campos salvos, mas o status não pôde ser alterado.')
          creator.refreshTasks?.()
          return false
        }
      }
      savedSnapshotRef.current = { status: nextStatus }
      clearDirty()
      creator.refreshTasks?.()
      return true
    } catch (error) {
      console.error('[hub:desc] save manual falhou', target.id, error)
      toast.danger(
        error instanceof Error
          ? `Não foi possível salvar: ${error.message}`
          : 'Não foi possível salvar as alterações.',
      )
      return false
    } finally {
      setSaving(false)
    }
  }

  // (Removido: flush de título do autosave — título agora é rascunho local.)

  function openTaskDetails(task: Task) {
    // Rascunho de subtarefa não acompanha a navegação: limpa (a criação é
    // sempre explícita via botão/Enter, nunca automática).
    clearSubtaskDraft()
    // Salva o rascunho da tarefa atual ANTES de trocar (await: evita salvar
    // no id errado). Se falhar, continua na tarefa atual para não perder nada.
    void (async () => {
      const ok = await saveDraft({ silent: true })
      if (!ok) return
      loadedTaskIdRef.current = task.id
      clearDirty()
      setCurrentTask(task)
      setTitleDraft(task.title)
      titleDraftRef.current = task.title
      const json = taskDesc(task)
      descriptionDraftRef.current = json
      setEditorInitial(json)
      savedSnapshotRef.current = { status: task.status }
    })()
  }

  function handleTitleChange(value: string) {
    setTitleDraft(value)
    titleDraftRef.current = value
    const target = currentTaskRef.current
    if (!target) return
    // Rascunho local: o título entra no saveDraft (Salvar/subtarefa/Fechar).
    setCurrentTask((prev) => (prev ? { ...prev, title: value } : null))
    markDirty()
  }

  function handleDescriptionChange(json: SerializedEditorState) {
    // Sem setState aqui de propósito: o editor (Lexical) já se atualiza
    // sozinho; notificar o React por tecla re-renderizava o drawer e travava.
    // Sem timer e sem network: só marca o rascunho como sujo.
    descriptionDraftRef.current = json
    if (!currentTaskRef.current) return
    markDirty()
  }

  /** Botão Salvar: cria a subtarefa pendente + persiste o rascunho + fecha. */
  async function handleManualSave() {
    const target = currentTaskRef.current
    if (!target || manualSaving) return
    const title = titleDraftRef.current.trim()
    if (!title) {
      toast.danger('Dê um título para a tarefa antes de salvar.')
      return
    }
    setManualSaving(true)
    try {
      // Subtarefa digitada mas não confirmada (sem Enter/botão): cria junto.
      await commitSubtaskDraft()
      const ok = await saveDraft()
      if (!ok) return
      toast.success('Todas as alterações foram salvas!')
      onOpenChange(false)
    } finally {
      setManualSaving(false)
    }
  }

  /**
   * Todo fechar salva (X, botão Fechar, backdrop): persiste a subtarefa
   * pendente + o rascunho antes de fechar. Falha mantém o drawer aberto
   * para não perder a digitação.
   */
  function handleCloseWithSave() {
    if (manualSaving || saving) return
    // Fechar descarta a decisão de conflito pendente (nada foi salvo).
    pendingSubtaskRef.current = null
    pendingDateEditRef.current = null
    setDateConflict(null)
    void (async () => {
      const target = currentTaskRef.current
      if (target?.id && (dirtyRef.current || newSubtaskTitle.trim())) {
        setManualSaving(true)
        try {
          await commitSubtaskDraft()
          const ok = await saveDraft({ silent: true })
          if (!ok) return
        } finally {
          setManualSaving(false)
        }
      }
      onOpenChange(false)
    })()
  }
  function handleStartDate(value: string) {
    if (!currentTask) return
    const next = value || null
    if (next && currentTask.due_date && next > currentTask.due_date) {
      toast.danger('A data de início deve ser anterior à data de conclusão.')
      return
    }
    // Subtarefa? Fora da janela do pai decide no modal — antes de stagear.
    if (
      currentTask.parent_id &&
      maybeOpenDateEditConflict({
        subtaskId: currentTask.id,
        parentId: currentTask.parent_id,
        start: next,
        due: currentTask.due_date ?? null,
        apply: 'staged',
      })
    ) return
    commitTaskPatch({ start_date: next })
  }

  function handleDueDate(value: string) {
    if (!currentTask) return
    const next = value || null
    if (next && currentTask.start_date && currentTask.start_date > next) {
      toast.danger('A data de conclusão deve ser posterior à data de início.')
      return
    }
    // Subtarefa? Fora da janela do pai decide no modal — antes de stagear.
    if (
      currentTask.parent_id &&
      maybeOpenDateEditConflict({
        subtaskId: currentTask.id,
        parentId: currentTask.parent_id,
        start: currentTask.start_date ?? null,
        due: next,
        apply: 'staged',
      })
    ) return
    commitTaskPatch({ due_date: next })
  }

  function handleToggleAssignee(userId: string) {
    if (!currentTask) return
    const currentAssignees =
      currentTask.assignees && currentTask.assignees.length > 0
        ? currentTask.assignees
        : currentTask.assigned_to
          ? [currentTask.assigned_to]
          : []

    const isAdding = !currentAssignees.includes(userId)
    let nextAssignees: string[]
    if (!isAdding) {
      nextAssignees = currentAssignees.filter((id) => id !== userId)
    } else {
      nextAssignees = [...currentAssignees, userId]
    }

    commitTaskPatch({
      assignees: nextAssignees,
      assigned_to: nextAssignees[0] ?? null,
    })

    if (isAdding && currentTask.id && userId !== creator.currentUserId) {
      void notifyAssigneesByEmail(currentTask.id, [userId])
    }
  }

  function handleAddTag() {
    if (!currentTask) return
    const cleanTag = tagInput.trim().replace(/^#/, '').toLowerCase()
    if (!cleanTag) return
    const currentTags = currentTask.tags ?? []
    if (currentTags.includes(cleanTag)) {
      setTagInput('')
      return
    }
    const nextTags = [...currentTags, cleanTag]
    commitTaskPatch({ tags: nextTags })
    setTagInput('')
  }

  function handleRemoveTag(tagToRemove: string) {
    if (!currentTask) return
    const currentTags = currentTask.tags ?? []
    const nextTags = currentTags.filter((t) => t !== tagToRemove)
    commitTaskPatch({ tags: nextTags })
  }

  function handleAddCategory() {
    if (!currentTask) return
    const clean = categoryInput.trim().toLowerCase().replace(/\s+/g, '-')
    if (!clean) return
    const current = currentTask.categories ?? []
    if (current.includes(clean)) {
      setCategoryInput('')
      return
    }
    commitTaskPatch({ categories: [...current, clean] })
    setCategoryInput('')
  }

  function handleRemoveCategory(catToRemove: string) {
    if (!currentTask) return
    const current = currentTask.categories ?? []
    commitTaskPatch({ categories: current.filter((c) => c !== catToRemove) })
  }

  async function handleCreate() {
    const title = titleDraft.trim()
    if (!title || !createProjectId) return
    try {
      await creator.createTask({
        title,
        project_id: createProjectId,
        status: 'backlog',
        assigned_to: creator.currentUserId,
      })
      setTitleDraft('')
      toast.success('Tarefa criada com sucesso!')
      onOpenChange(false)
    } catch (error) {
      toast.danger(
        error instanceof Error ? error.message : 'Não foi possível criar a tarefa.',
      )
    }
  }

  /** Limpa o box de nova subtarefa. */
  function clearSubtaskDraft() {
    setNewSubtaskTitle('')
    setNewSubtaskDesc('')
    setNewSubtaskDue('')
  }

  /**
   * Cria a subtarefa — SOMENTE por ação explícita (botão ou Enter).
   * Antes de criar, persiste o rascunho do pai (um dos 3 gatilhos de save).
   * Se as datas caírem fora da janela da tarefa pai, abre o modal de decisão
   * e NÃO grava nada até o usuário escolher como resolver.
   */
  async function commitSubtaskDraft(): Promise<boolean> {
    const parent = currentTaskRef.current
    const title = newSubtaskTitle.trim()
    if (!title || !parent?.id || !parent.project_id) return false
    if (subtaskCommittingRef.current) return false
    subtaskCommittingRef.current = true
    const desc = newSubtaskDesc.trim()
    const due = newSubtaskDue
    try {
      // Gatilho de save: o pai vai junto com a subtarefa.
      const ok = await saveDraft({ silent: true })
      if (!ok) return false

      const payload = {
        title,
        description: desc,
        start_date: null,
        due_date: due || null,
      }
      const conflict = detectSubtaskConflict(
        { start_date: parent.start_date, due_date: parent.due_date },
        { start_date: payload.start_date, due_date: payload.due_date },
      )
      if (conflict) {
        pendingSubtaskRef.current = payload
        setDateConflict(conflict)
        return false
      }

      await creator.createTask({
        title,
        project_id: parent.project_id,
        parent_id: parent.id,
        status: 'todo',
        assigned_to: parent.assigned_to ?? null,
        start_date: payload.start_date,
        due_date: payload.due_date,
        description: desc ? buildSimpleLexicalJson(desc) : null,
      })
      clearSubtaskDraft()
      creator.refreshTasks?.()
      toast.success('Subtarefa criada com sucesso!')
      return true
    } catch (error) {
      toast.danger(
        error instanceof Error ? error.message : 'Não foi possível criar a subtarefa.',
      )
      return false
    } finally {
      subtaskCommittingRef.current = false
    }
  }

  /**
   * EDIÇÃO de subtarefa existente: checa a janela do pai antes de aplicar
   * uma mudança de data. Retorna true quando há conflito e o modal de
   * decisão foi aberto — o chamador NÃO deve aplicar a mudança.
   */
  function maybeOpenDateEditConflict(args: {
    subtaskId: string
    parentId: string
    start: string | null
    due: string | null
    apply: 'staged' | 'inline'
  }): boolean {
    const parent = creator.taskById?.(args.parentId)
    if (!parent) return false
    const conflict = detectSubtaskConflict(
      { start_date: parent.start_date, due_date: parent.due_date },
      { start_date: args.start, due_date: args.due },
    )
    if (!conflict) return false
    pendingDateEditRef.current = {
      taskId: args.subtaskId,
      parentId: args.parentId,
      apply: args.apply,
      start: args.start,
      due: args.due,
    }
    setDateConflict(conflict)
    return true
  }

  /** Aplica as datas resolvidas na subtarefa, no modelo de save do gatilho. */
  function applyPendingEditDates(pending: {
    taskId: string
    apply: 'staged' | 'inline'
    start: string | null
    due: string | null
  }) {
    if (pending.apply === 'staged') {
      // Subtarefa aberta no drawer: entra no rascunho e salva junto com
      // Salvar/Fechar (modelo de save explícito do drawer).
      if (currentTaskRef.current?.id === pending.taskId) {
        commitTaskPatch({ start_date: pending.start, due_date: pending.due })
      }
    } else {
      // DateInput inline da lista do pai: salva na hora.
      handleUpdateSubtask(pending.taskId, {
        start_date: pending.start,
        due_date: pending.due,
      })
    }
  }

  /** Opção 1 (edição): estende o período do pai p/ caber as datas desejadas. */
  async function extendParentForPendingEdit() {
    const pending = pendingDateEditRef.current
    if (!pending) return
    const parent = creator.taskById?.(pending.parentId)
    if (!parent) {
      cancelConflict()
      return
    }
    setConflictBusy(true)
    try {
      const nextParent = extendParentToFitSubtask(
        { start_date: parent.start_date, due_date: parent.due_date },
        { start_date: pending.start, due_date: pending.due },
      )
      if (nextParent.start_date !== parent.start_date || nextParent.due_date !== parent.due_date) {
        await creator.updateTask({
          id: parent.id,
          patch: {
            start_date: nextParent.start_date,
            due_date: nextParent.due_date,
          },
        })
        creator.refreshTasks?.()
      }
      pendingDateEditRef.current = null
      setDateConflict(null)
      applyPendingEditDates(pending)
    } catch (error) {
      toast.danger(
        error instanceof Error ? error.message : 'Não foi possível ajustar a tarefa principal.',
      )
    } finally {
      setConflictBusy(false)
    }
  }

  /** Opção 2 (edição): move a subtarefa para dentro da janela do pai. */
  async function fitPendingEditIntoParent() {
    const pending = pendingDateEditRef.current
    if (!pending) return
    const parent = creator.taskById?.(pending.parentId)
    if (!parent) {
      cancelConflict()
      return
    }
    setConflictBusy(true)
    try {
      const fitted = fitSubtaskIntoParent(
        { start_date: parent.start_date, due_date: parent.due_date },
        { start_date: pending.start, due_date: pending.due },
      )
      pendingDateEditRef.current = null
      setDateConflict(null)
      applyPendingEditDates({ ...pending, start: fitted.start_date, due: fitted.due_date })
    } finally {
      setConflictBusy(false)
    }
  }

  /** Opção 1 do modal: estende o período do pai para caber a subtarefa. */
  async function resolveConflictByParent() {
    // Fluxo de EDIÇÃO (datas de subtarefa existente) tem prioridade
    // sobre o fluxo de criação.
    if (pendingDateEditRef.current) {
      await extendParentForPendingEdit()
      return
    }
    const parent = currentTaskRef.current
    const pending = pendingSubtaskRef.current
    if (!parent?.id || !pending) return
    setConflictBusy(true)
    try {
      const nextParent = extendParentToFitSubtask(
        { start_date: parent.start_date, due_date: parent.due_date },
        { start_date: pending.start_date, due_date: pending.due_date },
      )
      if (nextParent.start_date !== parent.start_date || nextParent.due_date !== parent.due_date) {
        await creator.updateTask({
          id: parent.id,
          patch: {
            start_date: nextParent.start_date,
            due_date: nextParent.due_date,
          },
        })
        setCurrentTask((prev) =>
          prev ? { ...prev, ...nextParent } : prev,
        )
        if (currentTaskRef.current) {
          currentTaskRef.current = { ...currentTaskRef.current, ...nextParent }
        }
        creator.refreshTasks?.()
      }
      pendingSubtaskRef.current = null
      setDateConflict(null)
      await createPendingSubtask()
    } catch (error) {
      toast.danger(
        error instanceof Error ? error.message : 'Não foi possível ajustar a tarefa principal.',
      )
    } finally {
      setConflictBusy(false)
    }
  }

  /** Opção 2 do modal: ajusta a subtarefa para a janela do pai. */
  async function resolveConflictBySubtask() {
    // Fluxo de EDIÇÃO (datas de subtarefa existente) tem prioridade
    // sobre o fluxo de criação.
    if (pendingDateEditRef.current) {
      await fitPendingEditIntoParent()
      return
    }
    const parent = currentTaskRef.current
    const pending = pendingSubtaskRef.current
    if (!parent || !pending) return
    setConflictBusy(true)
    try {
      const fitted = fitSubtaskIntoParent(
        { start_date: parent.start_date, due_date: parent.due_date },
        { start_date: pending.start_date, due_date: pending.due_date },
      )
      pendingSubtaskRef.current = { ...pending, ...fitted }
      setDateConflict(null)
      await createPendingSubtask()
    } finally {
      setConflictBusy(false)
    }
  }

  function cancelConflict() {
    pendingSubtaskRef.current = null
    pendingDateEditRef.current = null
    setDateConflict(null)
  }

  /** Grava a subtarefa pendente (já com as datas resolvidas). */
  async function createPendingSubtask() {
    const parent = currentTaskRef.current
    const pending = pendingSubtaskRef.current
    if (!parent?.id || !parent.project_id || !pending) return false
    try {
      await creator.createTask({
        title: pending.title,
        project_id: parent.project_id,
        parent_id: parent.id,
        status: 'todo',
        assigned_to: parent.assigned_to ?? null,
        start_date: pending.start_date,
        due_date: pending.due_date,
        description: pending.description ? buildSimpleLexicalJson(pending.description) : null,
      })
      clearSubtaskDraft()
      creator.refreshTasks?.()
      toast.success('Subtarefa criada com sucesso!')
      return true
    } catch (error) {
      toast.danger(
        error instanceof Error ? error.message : 'Não foi possível criar a subtarefa.',
      )
      return false
    }
  }

  /** Enter no box = cria na hora e foca o título para a próxima subtarefa. */
  function handleSubtaskKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return
    e.preventDefault()
    void commitSubtaskDraft().then((created) => {
      if (created) newSubtaskTitleRef.current?.focus()
    })
  }

  function handleSubtaskManual() {
    void commitSubtaskDraft().then((created) => {
      if (created) newSubtaskTitleRef.current?.focus()
    })
  }
  // (Removido: flush de subtarefa no unmount — Fechar/Salvar salvam antes.)

  function handleUpdateSubtask(subtaskId: string, patch: Partial<Task>) {
    void creator.updateTask({ id: subtaskId, patch })
      .then(() => creator.refreshTasks?.())
      .catch((error) => toast.danger(
        error instanceof Error
          ? `Erro ao atualizar subtarefa: ${error.message}`
          : 'Erro ao atualizar subtarefa.',
      ))
  }

  function handleToggleSubtask(subtaskId: string, isDone: boolean) {
    const nextStatus: TaskStatus = isDone ? 'done' : 'todo'
    void creator.moveTaskStatus({ id: subtaskId, status: nextStatus })
      .then(() => {
        creator.refreshTasks?.()
        toast.success(isDone ? 'Subtarefa concluída!' : 'Subtarefa reaberta.')
      })
      .catch(() => toast.danger('Erro ao alterar subtarefa.'))
  }

  function handleDeleteSubtask(subtaskId: string) {
    void creator.deleteTask(subtaskId)
      .then(() => {
        creator.refreshTasks?.()
        toast.success('Subtarefa excluída.')
      })
      .catch(() => toast.danger('Erro ao excluir subtarefa.'))
  }

  async function handleAddComment() {
    const content = newComment.trim()
    if (!content || !currentTask) return
    try {
      await comments.addComment(content)
      setNewComment('')
    } catch (error) {
      toast.danger(
        error instanceof Error ? error.message : 'Não foi possível enviar o comentário.',
      )
    }
  }

  async function handleDelete() {
    if (!currentTask) return
    try {
      await creator.deleteTask(currentTask.id)
      setConfirmDelete(false)
      onOpenChange(false)
      toast.success('Tarefa excluída.')
    } catch (error) {
      toast.danger(
        error instanceof Error ? error.message : 'Não foi possível excluir a tarefa.',
      )
    }
  }

  const subtasks = currentTask ? creator.childrenOf(currentTask.id) : []

  if (!open) return null

  return (
    <>
      {/* Backdrop: todo fechar salva */}
      <div
        className="fixed inset-0 z-40 bg-black/60 backdrop-blur-xs transition-opacity animate-in fade-in"
        onClick={handleCloseWithSave}
      />

      {/* Modal Centralizado de Detalhes da Tarefa */}
      <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 md:p-8 pointer-events-none">
        <div
          className="pointer-events-auto flex flex-col w-full max-w-4xl max-h-[92vh] rounded-2xl border border-border bg-card shadow-2xl animate-in zoom-in-95 duration-200 select-text overflow-hidden"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Modal Header */}
          <div className="flex h-14 shrink-0 items-center justify-between border-b border-border bg-card/95 px-6 backdrop-blur">
            <div className="flex items-center gap-2">
              <i className="fa-regular fa-rectangle-list text-[#7b68ee] text-sm" />
              <h2 className="text-sm font-bold text-foreground">
                {isNew ? 'Nova Tarefa' : 'Detalhes da Tarefa'}
              </h2>
              {saving && (
                <span className="text-[10px] text-muted-foreground animate-pulse font-medium">
                  Salvando...
                </span>
              )}
              {isDirty && !saving && (
                <span className="text-[10px] font-medium text-amber-600">
                  Alterações não salvas
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={handleCloseWithSave}
              aria-label="Fechar modal"
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-border bg-background text-muted-foreground transition hover:bg-muted hover:text-foreground shadow-2xs"
            >
              <i className="fa-solid fa-xmark text-sm" />
            </button>
          </div>

          {/* Modal Scrollable Body */}
          <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          {isNew ? (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-foreground">Projeto *</Label>
                <Select.Root
                  selectedKey={createProjectId}
                  onSelectionChange={(value) =>
                    setCreateProjectId(typeof value === 'string' ? value : null)
                  }
                  aria-label="Projeto da tarefa"
                  className="w-full"
                  placeholder="Selecione um projeto"
                >
                  <Select.Trigger className="rounded-md border border-border bg-background">
                    <Select.Value />
                  </Select.Trigger>
                  <Select.Popover>
                    <ListBox.Root className="rounded-md border border-border bg-card">
                      {projects.length === 0 ? (
                        <ListBox.Item id="__none" isDisabled textValue="Crie um projeto primeiro">
                          Crie um projeto primeiro
                        </ListBox.Item>
                      ) : (
                        projects.map((project) => (
                          <ListBox.Item key={project.id} id={project.id} textValue={project.name}>
                            <span className="inline-flex items-center gap-2">
                              <span
                                className="size-2 rounded-full"
                                style={{ backgroundColor: project.color }}
                              />
                              {project.name}
                            </span>
                          </ListBox.Item>
                        ))
                      )}
                    </ListBox.Root>
                  </Select.Popover>
                </Select.Root>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-foreground">Título da Tarefa *</Label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  placeholder="Digite o título da tarefa..."
                  className="w-full rounded-md border border-border bg-background px-3 py-2 text-xs font-medium text-foreground placeholder:text-muted-foreground focus:border-[#7b68ee] focus:outline-none shadow-2xs"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleCreate()
                  }}
                />
              </div>

              <Button
                variant="primary"
                className="w-full rounded-md bg-[#7b68ee] text-xs font-semibold text-white hover:bg-[#6c5ce7]"
                onPress={() => void handleCreate()}
                isDisabled={!titleDraft.trim() || !createProjectId}
              >
                <i className="fa-solid fa-plus mr-1.5" />
                Criar Tarefa
              </Button>
            </div>
          ) : currentTask && (
            <div className="space-y-4">
              {/* Painel de Triagem de Pós-Venda (se aplicável) */}
              <PosVendaDrawerSection
                task={currentTask}
                onPatch={commitTaskPatch}
              />

              {/* Title Input with highlighted border */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-foreground">Título da Tarefa</Label>
                <input
                  type="text"
                  value={titleDraft}
                  onChange={(e) => handleTitleChange(e.target.value)}
                  placeholder="Título da tarefa..."
                  className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm font-bold text-foreground placeholder:text-muted-foreground focus:border-[#7b68ee] focus:outline-none shadow-2xs"
                />
              </div>

              {/* Description Editor with highlighted border */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-foreground">Descrição</Label>
                <div className="rounded-md border border-border bg-background p-1.5 shadow-2xs">
                  <LexicalEditor
                    key={currentTask.id}
                    namespace={`hub-drawer-${currentTask.id}`}
                    initialValue={editorInitial}
                    onChange={handleDescriptionChange}
                  />
                </div>
              </div>

              <Separator className="my-2" />

              {/* Tags / Etiquetas */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-foreground">Etiquetas / Tags</Label>
                <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-border bg-background p-2 shadow-2xs">
                  {(currentTask.tags ?? []).map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-1 rounded-md border border-[#7b68ee]/30 bg-[#7b68ee]/15 px-2 py-0.5 text-xs font-semibold text-[#7b68ee]"
                    >
                      <span>#{tag}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveTag(tag)}
                        className="cursor-pointer text-[#7b68ee]/70 transition hover:text-red-500"
                        title="Remover tag"
                      >
                        <i className="fa-solid fa-xmark text-[10px]" />
                      </button>
                    </span>
                  ))}
                  <input
                    type="text"
                    placeholder="Adicionar tag (Enter)..."
                    value={tagInput}
                    onChange={(e) => setTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ',') {
                        e.preventDefault()
                        handleAddTag()
                      }
                    }}
                    className="min-w-[130px] flex-1 bg-transparent px-1 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
                  />
                </div>
              </div>

              {/* Categorias */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-foreground">Categorias</Label>
                <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-border bg-background p-2 shadow-2xs">
                  {(currentTask.categories ?? []).map((cat) => {
                    const colors = categoryColors(cat)
                    return (
                      <span
                        key={cat}
                        className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-semibold"
                        style={{
                          color: colors.fg,
                          backgroundColor: colors.bg,
                          borderColor: colors.border,
                        }}
                      >
                        <span>{cat}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveCategory(cat)}
                          className="cursor-pointer opacity-60 transition hover:opacity-100 hover:text-red-500"
                          title="Remover categoria"
                        >
                          <i className="fa-solid fa-xmark text-[10px]" />
                        </button>
                      </span>
                    )
                  })}
                  <input
                    type="text"
                    placeholder="Adicionar categoria (Enter)..."
                    value={categoryInput}
                    onChange={(e) => setCategoryInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ',') {
                        e.preventDefault()
                        handleAddCategory()
                      }
                    }}
                    list="hub-category-suggestions"
                    className="min-w-[130px] flex-1 bg-transparent px-1 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
                  />
                  <datalist id="hub-category-suggestions">
                    {CATEGORY_SUGGESTIONS.map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                </div>
              </div>

              {/* Attributes Grid */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-foreground">Status</Label>
                  <StatusSelect
                    value={currentTask.status}
                    statuses={
                      currentTask.project_id
                        ? resolveStatusesByProjectId(currentTask.project_id, projects, folders)
                        : statuses
                    }
                    onChange={(status) => commitTaskPatch({ status })}
                    ariaLabel="Alterar status"
                    size="md"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-foreground">Prioridade</Label>
                  <Select.Root
                    selectedKey={currentTask.priority}
                    onSelectionChange={(value) =>
                      commitTaskPatch({ priority: value as TaskPriority })
                    }
                    aria-label="Alterar prioridade"
                    className="w-full"
                  >
                    <Select.Trigger className="rounded-md border border-border bg-background shadow-2xs">
                      <Select.Value />
                    </Select.Trigger>
                    <Select.Popover>
                      <ListBox.Root className="rounded-md border border-border bg-card">
                        {TASK_PRIORITIES.map((priority) => (
                          <ListBox.Item key={priority} id={priority} textValue={PRIORITY_LABELS[priority]}>
                            {PRIORITY_LABELS[priority]}
                          </ListBox.Item>
                        ))}
                      </ListBox.Root>
                    </Select.Popover>
                  </Select.Root>
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label className="text-xs font-semibold text-foreground">Responsáveis</Label>
                  <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-border bg-background p-2 shadow-2xs">
                    {(() => {
                      const currentAssignees =
                        currentTask.assignees && currentTask.assignees.length > 0
                          ? currentTask.assignees
                          : currentTask.assigned_to
                            ? [currentTask.assigned_to]
                            : []

                      return (
                        <>
                          {currentAssignees.length === 0 && (
                            <span className="text-xs text-muted-foreground italic mr-2">
                              — nenhum responsável —
                            </span>
                          )}
                          {currentAssignees.map((userId) => {
                            const member = members.find((m) => m.id === userId)
                            const name =
                              member?.full_name ?? member?.username ?? 'Usuário'
                            const initials = name.slice(0, 2).toUpperCase()
                            return (
                              <span
                                key={userId}
                                className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/50 px-2 py-0.5 text-xs font-medium text-foreground"
                              >
                                {member?.avatar_url ? (
                                  <img
                                    src={member.avatar_url}
                                    alt={name}
                                    className="size-4.5 rounded-full object-cover ring-1 ring-border shadow-2xs"
                                  />
                                ) : (
                                  <span
                                    className="flex size-4.5 items-center justify-center rounded-full text-[9px] font-bold text-white shadow-2xs"
                                    style={{ backgroundColor: userColor(userId) }}
                                  >
                                    {initials}
                                  </span>
                                )}
                                <span>{name}</span>
                                <button
                                  type="button"
                                  onClick={() => handleToggleAssignee(userId)}
                                  className="cursor-pointer text-muted-foreground hover:text-red-500 ml-0.5"
                                  title="Remover responsável"
                                >
                                  <i className="fa-solid fa-xmark text-[10px]" />
                                </button>
                              </span>
                            )
                          })}
                          <select
                            value=""
                            onChange={(e) => {
                              if (e.target.value) {
                                handleToggleAssignee(e.target.value)
                                e.target.value = ''
                              }
                            }}
                            aria-label="Adicionar responsável"
                            className="cursor-pointer rounded-md border border-border/80 bg-background px-2 py-1 text-xs font-semibold text-[#7b68ee] hover:bg-muted/50"
                          >
                            <option value="" disabled>
                              + Adicionar responsável...
                            </option>
                            {members.map((member) => (
                              <option
                                key={member.id}
                                value={member.id}
                                disabled={currentAssignees.includes(member.id)}
                              >
                                {member.full_name ?? member.username}{' '}
                                {currentAssignees.includes(member.id) ? '✓' : ''}
                              </option>
                            ))}
                          </select>
                        </>
                      )
                    })()}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-foreground">Horas Estimadas</Label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={currentTask.estimated_hours != null ? String(currentTask.estimated_hours) : ''}
                    onChange={(e) => {
                      const raw = e.target.value
                      const value = raw === '' ? null : Number.parseFloat(raw)
                      if (value !== null && !Number.isNaN(value)) {
                        commitTaskPatch({ estimated_hours: Math.max(0, value) })
                      }
                    }}
                    placeholder="0"
                    className="w-full rounded-md border border-border bg-background px-3 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-[#7b68ee] focus:outline-none shadow-2xs"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-foreground">Início</Label>
                  <DateInput
                    value={currentTask.start_date ?? ''}
                    onChange={handleStartDate}
                    ariaLabel="Data de início"
                    className="w-full rounded-md border border-border bg-background px-3 py-1.5 text-xs text-foreground focus:border-[#7b68ee] focus:outline-none shadow-2xs"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold text-foreground">Conclusão</Label>
                  <DateInput
                    value={currentTask.due_date ?? ''}
                    onChange={handleDueDate}
                    ariaLabel="Data de conclusão"
                    className={`w-full rounded-md border border-border bg-background px-3 py-1.5 text-xs text-foreground focus:border-[#7b68ee] focus:outline-none shadow-2xs ${
                      currentTask.due_date &&
                      currentTask.due_date < todayIso() &&
                      currentTask.status !== 'done'
                        ? 'border-red-500 font-semibold text-red-600'
                        : ''
                    }`}
                  />
                </div>
              </div>

              <Separator className="my-2" />

              {/* Enhanced Subtasks Section: Checkbox, Title, Description & Due Date */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-bold text-foreground">
                    Subtarefas{' '}
                    <span className="font-normal text-muted-foreground">
                      ({subtasks.length})
                    </span>
                  </Label>
                  <span className="text-[11px] text-muted-foreground">
                    {subtasks.filter((s) => s.status === 'done').length}/{subtasks.length} concluída(s)
                  </span>
                </div>

                {/* Subtask list */}
                <div className="space-y-2">
                  {subtasks.length === 0 && (
                    <p className="rounded-md border border-dashed border-border p-3 text-center text-xs text-muted-foreground">
                      Nenhuma subtarefa adicionada.
                    </p>
                  )}
                  {subtasks.map((subtask) => {
                    const subtaskDescText = extractDescriptionText(subtask.description)
                    const isSubtaskDone = subtask.status === 'done'
                    return (
                      <div
                        key={subtask.id}
                        className={`rounded-md border border-border p-2.5 shadow-2xs transition space-y-2 ${
                          isSubtaskDone ? 'bg-emerald-500/5 border-emerald-500/30' : 'bg-background'
                        }`}
                      >
                        {/* Subtask Header Row: Checkbox, Title, Actions */}
                        <div className="flex items-center gap-2">
                          <Checkbox
                            isSelected={isSubtaskDone}
                            onChange={(checked) => handleToggleSubtask(subtask.id, checked)}
                            aria-label={`Concluir subtarefa ${subtask.title}`}
                          />
                          <input
                            type="text"
                            key={`${subtask.id}-title-${subtask.updated_at}`}
                            defaultValue={subtask.title}
                            onBlur={(e) => {
                              const val = e.target.value.trim()
                              if (val && val !== subtask.title) {
                                handleUpdateSubtask(subtask.id, { title: val })
                              }
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.currentTarget.blur()
                              }
                            }}
                            placeholder="Título da subtarefa..."
                            className={`flex-1 rounded border border-transparent bg-transparent px-1.5 py-0.5 text-xs font-semibold focus:border-[#7b68ee] focus:bg-background focus:outline-none ${
                              isSubtaskDone ? 'text-muted-foreground line-through' : 'text-foreground'
                            }`}
                          />

                          {/* Open Subtask Details in Drawer */}
                          <button
                            type="button"
                            onClick={() => openTaskDetails(subtask)}
                            title="Editar detalhes completos desta subtarefa"
                            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded text-muted-foreground transition hover:bg-muted hover:text-[#7b68ee]"
                          >
                            <i className="fa-solid fa-arrow-up-right-from-square text-[11px]" />
                          </button>

                          {/* Delete Subtask */}
                          <button
                            type="button"
                            onClick={() => handleDeleteSubtask(subtask.id)}
                            title="Excluir subtarefa"
                            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded text-muted-foreground transition hover:bg-muted hover:text-red-500"
                          >
                            <i className="fa-solid fa-trash text-[11px]" />
                          </button>
                        </div>

                        {/* Subtask Details Row: Description & Due Date */}
                        <div className="flex flex-wrap items-center gap-2 pl-6">
                          <input
                            type="text"
                            key={`${subtask.id}-desc-${subtask.updated_at}`}
                            defaultValue={subtaskDescText}
                            onBlur={(e) => {
                              const val = e.target.value.trim()
                              if (val !== subtaskDescText) {
                                handleUpdateSubtask(subtask.id, {
                                  description: val ? buildSimpleLexicalJson(val) : null,
                                })
                              }
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.currentTarget.blur()
                              }
                            }}
                            placeholder="+ Descrição da subtarefa (Enter)..."
                            className="flex-1 min-w-[140px] rounded border border-border/60 bg-muted/20 px-2 py-1 text-[11px] text-foreground placeholder:text-muted-foreground/60 focus:border-[#7b68ee] focus:bg-background focus:outline-none"
                          />

                          <div className="flex items-center gap-1">
                            <i className="fa-regular fa-calendar text-[10px] text-muted-foreground" />
                            <DateInput
                              value={subtask.due_date ?? ''}
                              onChange={(iso) => {
                                const nextDue = iso || null
                                // Fora da janela da tarefa principal? Decide
                                // no modal antes de salvar.
                                if (
                                  maybeOpenDateEditConflict({
                                    subtaskId: subtask.id,
                                    parentId: subtask.parent_id ?? currentTask.id,
                                    start: subtask.start_date ?? null,
                                    due: nextDue,
                                    apply: 'inline',
                                  })
                                ) return
                                handleUpdateSubtask(subtask.id, { due_date: nextDue })
                              }}
                              ariaLabel={`Conclusão de ${subtask.title}`}
                              className="rounded border border-border/60 bg-muted/20 px-1.5 py-0.5 text-[11px] text-foreground focus:border-[#7b68ee] focus:bg-background focus:outline-none"
                            />
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>

                {/* Add New Subtask Form (criação só explícita: botão ou Enter) */}
                <div className="rounded-md border border-border bg-card p-3 space-y-2 shadow-2xs">
                  <span className="text-xs font-semibold text-foreground">
                    Nova Subtarefa
                  </span>
                  <input
                    ref={newSubtaskTitleRef}
                    type="text"
                    value={newSubtaskTitle}
                    onChange={(e) => setNewSubtaskTitle(e.target.value)}
                    onKeyDown={handleSubtaskKeyDown}
                    placeholder="Título da nova subtarefa..."
                    className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-[#7b68ee] focus:outline-none shadow-2xs"
                  />
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      value={newSubtaskDesc}
                      onChange={(e) => setNewSubtaskDesc(e.target.value)}
                      onKeyDown={handleSubtaskKeyDown}
                      placeholder="Descrição (opcional)..."
                      className="flex-1 min-w-[140px] rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground placeholder:text-muted-foreground focus:border-[#7b68ee] focus:outline-none shadow-2xs"
                    />
                    <DateInput
                      value={newSubtaskDue}
                      onChange={setNewSubtaskDue}
                      onKeyDown={handleSubtaskKeyDown}
                      min={currentTask?.start_date || undefined}
                      ariaLabel="Conclusão da nova subtarefa"
                      className="rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground focus:border-[#7b68ee] focus:outline-none shadow-2xs"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-[10px] text-muted-foreground">
                      {newSubtaskDue && currentTask?.start_date && newSubtaskDue < currentTask.start_date ? (
                        <span className="text-amber-600">
                          <i className="fa-solid fa-triangle-exclamation mr-1" />
                          Antes do início da tarefa ({newSubtaskDue}) — você será questionado ao criar.
                        </span>
                      ) : (
                        'Enter ou Adicionar cria. Salvar/Fechar inclui o digitado.'
                      )}
                    </span>
                    <Button
                      size="sm"
                      className="rounded-md bg-[#7b68ee] text-xs font-semibold text-white hover:bg-[#6c5ce7]"
                      onPress={handleSubtaskManual}
                      isDisabled={!newSubtaskTitle.trim()}
                    >
                      <i className="fa-solid fa-plus mr-1" />
                      Adicionar Subtarefa
                    </Button>
                  </div>
                </div>
              </div>

              <Separator className="my-2" />

              {/* Comments Section */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold text-foreground">
                    Comentários e Atividades{' '}
                    {comments.comments.length > 0 && (
                      <span className="font-normal text-muted-foreground">
                        ({comments.comments.length})
                      </span>
                    )}
                  </Label>
                  <button
                    type="button"
                    onClick={() => setShowChat(true)}
                    title="Abrir conversa em tela cheia"
                    className="flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1 text-[11px] font-semibold text-[#7b68ee] shadow-2xs transition hover:bg-[#7b68ee]/10"
                  >
                    <i className="fa-regular fa-comments text-xs" />
                    Conversa
                  </button>
                </div>
                <div
                  ref={commentScrollRef}
                  className="max-h-40 space-y-2 overflow-y-auto rounded-md border border-border bg-muted/20 p-2.5 text-xs shadow-2xs"
                >
                  {comments.comments.length === 0 && (
                    <p className="py-2 text-center text-xs text-muted-foreground">
                      Nenhum comentário ainda.
                    </p>
                  )}
                  {comments.comments.map((comment) => {
                    const isMine = comment.author_id === creator.currentUserId
                    const authorMember = members.find((m) => m.id === comment.author_id)
                    const authorName = authorMember?.full_name ?? authorMember?.username ?? 'Usuário'
                    return (
                      <div
                        key={comment.id}
                        className="rounded-md border border-border bg-background p-2.5 shadow-2xs"
                      >
                        <div className="mb-1 flex items-center justify-between text-[11px] text-muted-foreground">
                          <span className="font-semibold text-foreground">
                            {authorName}
                          </span>
                          <span>{formatDateTime(comment.created_at)}</span>
                        </div>
                        <p className="whitespace-pre-wrap text-xs text-foreground">{comment.content}</p>
                        {isMine && (
                          <div className="mt-1 flex justify-end">
                            <button
                              type="button"
                              onClick={() =>
                                void comments
                                  .deleteComment(comment.id)
                                  .catch(() =>
                                    toast.danger(
                                      'Não foi possível excluir o comentário.',
                                    ),
                                  )
                              }
                              className="cursor-pointer text-[10px] text-muted-foreground transition hover:text-red-600"
                            >
                              Excluir
                            </button>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>

                <div className="space-y-1.5">
                  <textarea
                    value={newComment}
                    onChange={(e) => setNewComment(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault()
                        void handleAddComment()
                      }
                    }}
                    placeholder="Escreva um comentário (Enter para enviar)..."
                    rows={2}
                    className="w-full resize-none rounded-md border border-border bg-background p-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-[#7b68ee] focus:outline-none shadow-2xs"
                  />
                  <div className="flex justify-end">
                    <Button
                      size="sm"
                      variant="outline"
                      className="rounded-md border border-border text-xs"
                      onPress={() => void handleAddComment()}
                      isDisabled={!newComment.trim()}
                    >
                      <i className="fa-regular fa-paper-plane mr-1" />
                      Comentar
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Drawer Sticky Footer with explicit Salvar button */}
        {currentTask && !isNew && (
          <div className="flex shrink-0 items-center justify-between border-t border-border bg-card/95 px-5 py-3 backdrop-blur">
            <Button
              variant="danger"
              size="sm"
              className="rounded-md text-xs"
              onPress={() => setConfirmDelete(true)}
            >
              <i className="fa-solid fa-trash mr-1" />
              Excluir
            </Button>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="rounded-md border border-border text-xs"
                onPress={handleCloseWithSave}
              >
                Fechar
              </Button>
              <Button
                variant="primary"
                size="sm"
                className="rounded-md bg-[#7b68ee] text-xs font-semibold text-white hover:bg-[#6c5ce7]"
                onPress={handleManualSave}
                isDisabled={manualSaving || !titleDraft.trim()}
              >
                <i className="fa-solid fa-floppy-disk mr-1" />
                {manualSaving ? 'Salvando...' : 'Salvar'}
              </Button>
            </div>
          </div>
        )}
        </div>
      </div>

      {/* Chat de comentários em modal */}
      {currentTask && !isNew && (
        <TaskCommentsModal
          open={showChat}
          onOpenChange={setShowChat}
          taskId={currentTask.id}
          taskTitle={currentTask.title}
          projectId={projectId}
          currentUserId={creator.currentUserId}
        />
      )}

      {/* Delete Confirmation Modal (custom com z-index 60 para ficar sobre o Drawer) */}
      {confirmDelete && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs animate-in fade-in"
          onClick={() => setConfirmDelete(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl space-y-4 animate-in zoom-in-95 duration-150"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 text-rose-500">
              <div className="flex size-10 items-center justify-center rounded-xl bg-rose-500/10">
                <i className="fa-solid fa-trash-can text-lg" />
              </div>
              <div>
                <h3 className="text-base font-bold text-foreground">Excluir Tarefa?</h3>
                <p className="text-xs text-muted-foreground">Esta ação não poderá ser desfeita</p>
              </div>
            </div>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Tem certeza que deseja excluir <strong>"{currentTask?.title}"</strong>? Todas as subtarefas e comentários vinculados também serão excluídos definitivamente.
            </p>
            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="rounded-lg border border-border bg-background px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted transition shadow-2xs cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleDelete()}
                className="flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 transition shadow-xs cursor-pointer"
              >
                <i className="fa-solid fa-trash text-xs" />
                <span>Sim, Excluir</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <SubtaskDateConflictModal
        conflict={dateConflict}
        // No fluxo de EDIÇÃO a subtarefa é quem está aberta no drawer — o
        // título certo é o do PAI dela. (Na criação, a tarefa aberta É o pai.)
        parentTitle={
          currentTask?.parent_id
            ? (creator.taskById?.(currentTask.parent_id)?.title ?? currentTask.title)
            : (currentTask?.title ?? '')
        }
        busy={conflictBusy}
        onExtendParent={() => void resolveConflictByParent()}
        onFitSubtask={() => void resolveConflictBySubtask()}
        onCancel={cancelConflict}
      />
    </>
  )
}