import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Button, Modal } from '@heroui/react'
import DateInput from '@/components/ui/DateInput'
import LexicalEditor from '@/components/tasks/LexicalEditor'
import StatusSelect from '@/components/tasks/StatusSelect'
import { useProjectMembers } from '@/hooks/useProjectMembers'
import { userColor } from '@/utils/colors'
import { CATEGORY_SUGGESTIONS, categoryColors } from '@/utils/categories'
import {
  PRIORITY_LABELS,
  TASK_PRIORITIES,
  resolveStatusesByProjectId,
} from '@/utils/status'
import type { SerializedEditorState } from 'lexical'
import { normalizeLexicalForSave } from '@/utils/lexical'
import type {
  Project,
  ProjectFolder,
  TaskPriority,
  TaskStatus,
} from '@/types/database'

export interface NewSubtaskInput {
  title: string
  due_date: string | null
}

export interface NewTaskInput {
  title: string
  project_id: string
  status: TaskStatus
  priority: TaskPriority
  assigned_to: string | null
  assignees: string[]
  start_date: string | null
  due_date: string | null
  estimated_hours: number | null
  description: SerializedEditorState | null
  categories: string[]
  subtasks: NewSubtaskInput[]
}

interface NewTaskModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projects: Project[]
  folders?: ProjectFolder[]
  initialProjectId: string | null
  initialStartDate?: string | null
  currentUserId: string
  onCreate: (input: NewTaskInput) => Promise<void>
}

const PRIORITY_COLORS: Record<TaskPriority, string> = {
  low: '#22c55e',
  medium: '#f59e0b',
  high: '#f97316',
  urgent: '#ef4444',
}

export default function NewTaskModal({
  open,
  onOpenChange,
  projects,
  folders = [],
  initialProjectId,
  initialStartDate,
  currentUserId,
  onCreate,
}: NewTaskModalProps) {
  const [projectId, setProjectId] = useState('')
  const [title, setTitle] = useState('')
  const [status, setStatus] = useState<TaskStatus>('todo')
  const [priority, setPriority] = useState<TaskPriority>('medium')
  const [assignees, setAssignees] = useState<string[]>([])
  const [startDate, setStartDate] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [hours, setHours] = useState('')
  // Conteúdo vivo da descrição em ref (sem setState por tecla/colagem):
  // notificar o React a cada mudança do Lexical re-renderizava o modal
  // inteiro e travava a aplicação ao colar. Lido só no submit.
  const descriptionDraftRef = useRef<SerializedEditorState | null>(null)
  function handleDescriptionChange(json: SerializedEditorState) {
    descriptionDraftRef.current = json
  }
  const [categories, setCategories] = useState<string[]>([])
  const [categoryInput, setCategoryInput] = useState('')
  const [subtasks, setSubtasks] = useState<NewSubtaskInput[]>([])
  const [subtaskInput, setSubtaskInput] = useState('')
  const [subtaskDueDate, setSubtaskDueDate] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const titleRef = useRef<HTMLInputElement>(null)
  const { members } = useProjectMembers(projectId || null)
  const projectStatuses = resolveStatusesByProjectId(projectId, projects, folders)

  useEffect(() => {
    if (!open) return
    const nextPid = initialProjectId ?? projects[0]?.id ?? ''
    setProjectId(nextPid)
    const initStatuses = resolveStatusesByProjectId(nextPid, projects, folders)
    setTitle('')
    setStatus(initStatuses.find((s) => s.id === 'todo')?.id ?? initStatuses[0]?.id ?? 'todo')
    setPriority('medium')
    setAssignees(currentUserId ? [currentUserId] : [])
    const initDate = initialStartDate ? initialStartDate.slice(0, 10) : ''
    setStartDate(initDate)
    setDueDate(initDate)
    setHours('')
    descriptionDraftRef.current = null
    setCategories([])
    setCategoryInput('')
    setSubtasks([])
    setSubtaskInput('')
    setSubtaskDueDate('')
    setError(null)
    setSubmitting(false)
    setTimeout(() => titleRef.current?.focus(), 80)
  }, [open, initialProjectId, initialStartDate, projects, folders, currentUserId])

  useEffect(() => {
    if (!open) return
    if (projectStatuses.length > 0 && !projectStatuses.some((s) => s.id === status)) {
      setStatus(projectStatuses.find((s) => s.id === 'todo')?.id ?? projectStatuses[0].id)
    }
  }, [open, projectId, projectStatuses, status])

  function addCategory() {
    const clean = categoryInput.trim().toLowerCase().replace(/\s+/g, '-')
    setCategoryInput('')
    if (!clean || categories.includes(clean)) return
    setCategories((prev) => [...prev, clean])
  }

  function toggleAssignee(userId: string) {    setAssignees((prev) =>
      prev.includes(userId)
        ? prev.filter((id) => id !== userId)
        : [...prev, userId],
    )
  }

  function addSubtask() {
    const value = subtaskInput.trim()
    if (!value) return
    setSubtasks((prev) => [
      ...prev,
      { title: value, due_date: subtaskDueDate || null },
    ])
    setSubtaskInput('')
    setSubtaskDueDate('')
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!title.trim() || !projectId) {
      setError('Preencha o título e selecione um projeto.')
      return
    }
    if (startDate && dueDate && startDate > dueDate) {
      setError('A data de início não pode ser depois da conclusão.')
      return
    }
    setSubmitting(true)
    setError(null)
    const parsedHours = Number.parseFloat(hours)
    const estimated_hours =
      hours.trim() === '' || Number.isNaN(parsedHours) ? null : parsedHours
    // Texto pendente no campo de subtarefa: sempre salvo junto — não exige
    // Enter nem clique no "+". É só salvar a tarefa mãe.
    const pendingSubtask = subtaskInput.trim()
      ? [{ title: subtaskInput.trim(), due_date: subtaskDueDate || null }]
      : []
    try {
      await onCreate({
        title: title.trim(),
        project_id: projectId,
        status,
        priority,
        assigned_to: assignees.length > 0 ? assignees[0] : null,
        assignees,
        start_date: startDate || null,
        due_date: dueDate || null,
        estimated_hours,
        description: normalizeLexicalForSave(descriptionDraftRef.current) as unknown as SerializedEditorState | null,
        categories,
        subtasks: [...subtasks, ...pendingSubtask],
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar tarefa.')
    } finally {
      setSubmitting(false)
    }
  }

  const canSubmit = !submitting && title.trim() !== '' && projectId !== ''
  const selectedProject = projects.find((p) => p.id === projectId)

  return (
    <Modal.Backdrop isOpen={open} onOpenChange={onOpenChange} isDismissable={false}>
      <Modal.Container>
        <Modal.Dialog className="flex max-h-[90vh] flex-col overflow-hidden sm:max-w-2xl">
          {/* Header */}
          <Modal.Header className="shrink-0 border-b border-border pb-3">
            <div className="flex items-center gap-2.5">
              <div className="flex size-8 items-center justify-center rounded-lg bg-primary/10">
                <i className="fa-solid fa-list-check text-sm text-primary" />
              </div>
              <div>
                <Modal.Heading className="text-base font-bold">Nova tarefa</Modal.Heading>
                {selectedProject && (
                  <p className="text-xs text-muted-foreground flex items-center gap-1.5 mt-0.5">
                    <span className="size-2 rounded-full" style={{ backgroundColor: selectedProject.color }} />
                    {selectedProject.name}
                  </p>
                )}
              </div>
            </div>
          </Modal.Header>

          <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <Modal.Body className="min-h-0 flex-1 space-y-5 overflow-y-auto py-5">

              {/* ── Título ── */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-foreground/80 uppercase tracking-wide">
                  Título <span className="text-destructive">*</span>
                </label>
                <input
                  ref={titleRef}
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="O que precisa ser feito?"
                  required
                  className="w-full rounded-xl border border-border bg-muted/30 px-4 py-3 text-sm font-medium text-foreground placeholder:text-muted-foreground/50 outline-none transition focus:border-primary focus:bg-background focus:ring-2 focus:ring-primary/20"
                />
              </div>

              {/* ── Seção: Projeto / Status / Prioridade / Responsável ── */}
              <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground flex items-center gap-1.5">
                  <i className="fa-solid fa-sliders text-[10px]" />
                  Configurações
                </p>

                <div className="grid grid-cols-2 gap-3">
                  {/* Projeto */}
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-foreground/70">Projeto</label>
                    <select
                      value={projectId}
                      onChange={(e) => setProjectId(e.target.value)}
                      required
                      className="w-full cursor-pointer rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium text-foreground outline-none transition hover:border-primary/50 focus:border-primary focus:ring-1 focus:ring-primary/20"
                    >
                      <option value="" disabled>Selecione…</option>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </select>
                    {/* Color swatch preview */}
                    {selectedProject && (
                      <div className="flex items-center gap-1.5 px-0.5">
                        <span className="size-2 rounded-full" style={{ backgroundColor: selectedProject.color }} />
                        <span className="text-[10px] text-muted-foreground">{selectedProject.name}</span>
                      </div>
                    )}
                  </div>

                  {/* Status */}
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-foreground/70">Status</label>
                    <StatusSelect
                      value={status}
                      statuses={projectStatuses}
                      onChange={setStatus}
                      ariaLabel="Status da nova tarefa"
                      size="md"
                    />
                  </div>

                  {/* Prioridade */}
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-foreground/70">Prioridade</label>
                    <div className="flex gap-1.5">
                      {TASK_PRIORITIES.map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => setPriority(p)}
                          className="flex-1 rounded-lg border border-border px-2 py-1.5 text-[10px] font-semibold text-foreground transition"
                          style={{
                            borderColor: priority === p ? PRIORITY_COLORS[p] : undefined,
                            backgroundColor: priority === p ? `${PRIORITY_COLORS[p]}15` : undefined,
                            color: priority === p ? PRIORITY_COLORS[p] : undefined,
                          }}
                        >
                          {PRIORITY_LABELS[p]}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Responsáveis */}
                  <div className="col-span-2 space-y-1">
                    <label className="block text-xs font-medium text-foreground/70">
                      Responsáveis
                      {assignees.length > 0 && (
                        <span className="ml-1.5 inline-flex items-center justify-center rounded-full bg-primary/15 px-1.5 py-0 text-[9px] font-bold text-primary">
                          {assignees.length}
                        </span>
                      )}
                    </label>
                    <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-background p-2">
                      {assignees.length === 0 && (
                        <span className="mr-1 text-[11px] text-muted-foreground italic">
                          — nenhum responsável —
                        </span>
                      )}
                      {assignees.map((userId) => {
                        const m = members.find((x) => x.id === userId)
                        const name = m?.full_name ?? m?.username ?? 'Usuário'
                        return (
                          <span
                            key={userId}
                            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/50 px-2 py-0.5 text-[11px] font-medium text-foreground"
                          >
                            <span
                              className="flex size-4 items-center justify-center rounded-full text-[8px] font-bold text-white"
                              style={{ backgroundColor: userColor(userId) }}
                            >
                              {name.charAt(0).toUpperCase()}
                            </span>
                            <span>{name}</span>
                            <button
                              type="button"
                              onClick={() => toggleAssignee(userId)}
                              className="cursor-pointer text-muted-foreground transition hover:text-red-500"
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
                            toggleAssignee(e.target.value)
                            e.target.value = ''
                          }
                        }}
                        aria-label="Adicionar responsável"
                        className="cursor-pointer rounded-md border border-border/80 bg-background px-2 py-1 text-[11px] font-semibold text-[#7b68ee] hover:bg-muted/50"
                      >
                        <option value="" disabled>
                          + Adicionar…
                        </option>
                        {members.map((m) => (
                          <option
                            key={m.id}
                            value={m.id}
                            disabled={assignees.includes(m.id)}
                          >
                            {m.full_name ?? m.username}{' '}
                            {assignees.includes(m.id) ? '✓' : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Categorias */}
                  <div className="col-span-2 space-y-1">
                    <label className="block text-xs font-medium text-foreground/70">
                      Categorias
                      <span className="ml-1.5 text-[10px] font-normal text-muted-foreground">
                        (ex: ig, youtube, rpg)
                      </span>
                    </label>
                    <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-background p-2">
                      {categories.map((cat) => {
                        const colors = categoryColors(cat)
                        return (
                          <span
                            key={cat}
                            className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold"
                            style={{
                              color: colors.fg,
                              backgroundColor: colors.bg,
                              borderColor: colors.border,
                            }}
                          >
                            {cat}
                            <button
                              type="button"
                              onClick={() =>
                                setCategories((prev) => prev.filter((c) => c !== cat))
                              }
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
                        value={categoryInput}
                        onChange={(e) => setCategoryInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ',') {
                            e.preventDefault()
                            addCategory()
                          }
                        }}
                        list="hub-new-task-categories"
                        placeholder="+ adicionar..."
                        className="min-w-[110px] flex-1 bg-transparent px-1 py-0.5 text-xs text-foreground placeholder:text-muted-foreground/60 focus:outline-none"
                      />
                      <datalist id="hub-new-task-categories">
                        {CATEGORY_SUGGESTIONS.map((s) => (
                          <option key={s} value={s} />
                        ))}
                      </datalist>
                    </div>
                  </div>
                </div>
              </div>

              {/* ── Seção: Datas & Horas ── */}
              <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground flex items-center gap-1.5">
                  <i className="fa-regular fa-calendar text-[10px]" />
                  Prazo & Esforço
                </p>
                <div className="grid grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-foreground/70">Início</label>
                    <DateInput
                      value={startDate}
                      onChange={setStartDate}
                      ariaLabel="Data de início"
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground outline-none transition hover:border-primary/50 focus:border-primary focus:ring-1 focus:ring-primary/20"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-foreground/70">Conclusão</label>
                    <DateInput
                      value={dueDate}
                      min={startDate || undefined}
                      onChange={setDueDate}
                      ariaLabel="Data de conclusão"
                      className={`w-full rounded-lg border bg-background px-3 py-2 text-xs text-foreground outline-none transition hover:border-primary/50 focus:border-primary focus:ring-1 focus:ring-primary/20 ${
                        startDate && dueDate && dueDate < startDate
                          ? 'border-destructive text-destructive'
                          : 'border-border'
                      }`}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-medium text-foreground/70">Horas est.</label>
                    <div className="relative">
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={hours}
                        onChange={(e) => setHours(e.target.value)}
                        placeholder="Ex.: 4"
                        className="w-full rounded-lg border border-border bg-background px-3 py-2 pr-8 text-xs text-foreground outline-none transition hover:border-primary/50 focus:border-primary focus:ring-1 focus:ring-primary/20"
                      />
                      <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground">h</span>
                    </div>
                  </div>
                </div>
                {/* Date validation warning */}
                {startDate && dueDate && dueDate < startDate && (
                  <p className="flex items-center gap-1.5 text-[11px] text-destructive">
                    <i className="fa-solid fa-triangle-exclamation text-[10px]" />
                    A data de conclusão está antes do início
                  </p>
                )}
              </div>

              {/* ── Seção: Descrição ── */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-foreground/80 uppercase tracking-wide">
                  <i className="fa-regular fa-file-lines mr-1.5 text-[10px]" />
                  Descrição
                </label>
                <div className="rounded-xl border border-border bg-background overflow-hidden">
                  <LexicalEditor
                    key={open ? 'new-task-open' : 'new-task-closed'}
                    namespace="hub-new-task-description"
                    initialValue={null}
                    onChange={handleDescriptionChange}
                    placeholder="Descreva a tarefa, contexto, links úteis…"
                  />
                </div>
              </div>

              {/* ── Seção: Subtarefas ── */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-foreground/80 uppercase tracking-wide">
                  <i className="fa-solid fa-list-check mr-1.5 text-[10px]" />
                  Subtarefas
                  {subtasks.length > 0 && (
                    <span className="ml-2 inline-flex items-center justify-center rounded-full bg-primary/15 px-1.5 py-0 text-[9px] font-bold text-primary normal-case tracking-normal">
                      {subtasks.length}
                    </span>
                  )}
                </label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    value={subtaskInput}
                    onChange={(e) => setSubtaskInput(e.target.value)}
                    placeholder="Adicione uma subtarefa e pressione Enter…"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') { e.preventDefault(); addSubtask() }
                    }}
                    className="flex-1 rounded-xl border border-border bg-muted/30 px-4 py-2.5 text-sm text-foreground placeholder:text-muted-foreground/50 outline-none transition focus:border-primary focus:bg-background focus:ring-2 focus:ring-primary/20"
                  />
                  <div className="flex gap-2">
                    <DateInput
                      value={subtaskDueDate}
                      min={startDate || undefined}
                      onChange={setSubtaskDueDate}
                      title="Data final da subtarefa"
                      ariaLabel="Data final da subtarefa"
                      wrapperClassName="flex-1"
                      className="w-full rounded-xl border border-border bg-background px-3 py-2.5 text-xs text-foreground outline-none transition hover:border-primary/50 focus:border-primary focus:ring-1 focus:ring-primary/20"
                    />
                    <button
                      type="button"
                      onClick={addSubtask}
                      disabled={!subtaskInput.trim()}
                      className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-background text-muted-foreground transition hover:border-primary hover:bg-primary/5 hover:text-primary disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <i className="fa-solid fa-plus text-sm" />
                    </button>
                  </div>
                </div>
                {subtasks.length > 0 && (
                  <div className="space-y-1.5">
                    {subtasks.map((subtask, index) => (
                      <div
                        key={`${index}-${subtask.title}`}
                        className="group flex items-center gap-2.5 rounded-lg border border-border/60 bg-muted/40 px-3 py-2 text-sm transition hover:border-border"
                      >
                        <i className="fa-regular fa-circle text-[10px] text-muted-foreground/50 shrink-0" />
                        <span className="min-w-0 flex-1 truncate text-foreground/90">{subtask.title}</span>
                        <DateInput
                          value={subtask.due_date ?? ''}
                          min={startDate || undefined}
                          onChange={(iso) =>
                            setSubtasks((prev) =>
                              prev.map((s, j) =>
                                j === index ? { ...s, due_date: iso || null } : s,
                              ),
                            )
                          }
                          title="Data final da subtarefa"
                          ariaLabel={`Data final de ${subtask.title}`}
                          wrapperClassName="shrink-0"
                          className="rounded-md border border-border bg-background px-1.5 py-1 text-[11px] text-foreground outline-none transition hover:border-primary/50 focus:border-primary"
                        />
                        <button
                          type="button"
                          aria-label={`Remover ${subtask.title}`}
                          onClick={() =>
                            setSubtasks((prev) => prev.filter((_, j) => j !== index))
                          }
                          className="shrink-0 text-muted-foreground/40 transition hover:text-destructive group-hover:opacity-100"
                        >
                          <i className="fa-solid fa-xmark text-xs" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Erro */}
              {error && (
                <div className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/8 px-3 py-2.5 text-sm text-destructive">
                  <i className="fa-solid fa-circle-exclamation shrink-0" />
                  <span>{error}</span>
                </div>
              )}
            </Modal.Body>

            <Modal.Footer className="shrink-0 border-t border-border pt-3">
              <Button
                variant="outline"
                type="button"
                size="sm"
                className="rounded-xl border-border px-4 text-xs font-semibold"
                onPress={() => onOpenChange(false)}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                size="sm"
                isDisabled={!canSubmit}
                className="rounded-xl bg-primary px-5 text-xs font-semibold text-primary-foreground shadow-xs hover:bg-primary/90 disabled:opacity-50"
              >
                {submitting ? (
                  <>
                    <i className="fa-solid fa-spinner fa-spin mr-2" />
                    Criando…
                  </>
                ) : (
                  <>
                    <i className="fa-solid fa-plus mr-2" />
                    Criar tarefa
                  </>
                )}
              </Button>
            </Modal.Footer>
          </form>
          <Modal.CloseTrigger />
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  )
}
