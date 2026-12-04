import { useMemo, useState, useRef, useEffect } from 'react'
import {
  DragDropContext,
  Draggable,
  Droppable,
  type DraggableProvided,
  type DropResult,
} from '@hello-pangea/dnd'
import { toast, Button } from '@heroui/react'
import DateInput from '@/components/ui/DateInput'
import CategoryFilter from '@/components/tasks/CategoryFilter'
import StatusSelect from '@/components/tasks/StatusSelect'
import TaskCommentsBadge from '@/components/tasks/TaskCommentsBadge'
import PosVendaCardBlock from '@/components/tasks/PosVendaCardBlock'
import AssigneePopover from '@/components/tasks/AssigneePopover'
import { isPosVendaTask } from '@/utils/posVenda'
import { useTaskCommentCounts } from '@/hooks/useTaskCommentCounts'
import { categoryColors } from '@/utils/categories'
import { applyVisibleOrderToFull, filterTasksFamily } from '@/utils/taskFilter'
import { duplicateTaskTree, isDescendantTask } from '@/utils/taskTree'
import { formatDate, todayIso } from '@/utils/format'
import {
  getStatusLabel,
  resolveStatusesByProjectId,
  TASK_PRIORITIES,
} from '@/utils/status'
import type { ProjectMember } from '@/lib/api/members'
import type { NewTaskInput } from '@/lib/api/tasks'
import type { KanbanStatusConfig, Project, ProjectFolder, Task, TaskPriority, TaskStatus, StatusCorreios, Json } from '@/types/database'

interface ListViewProps {
  tasks: Task[]
  projects: Project[]
  folders?: ProjectFolder[]
  grouped: boolean
  /** Projeto ativo — trocar de projeto limpa o filtro de categoria. */
  activeProjectId?: string | null
  statuses?: KanbanStatusConfig[]
  currentUserId?: string
  onOpenTask: (task: Task) => void
  memberOf: (id: string | null) => ProjectMember | null
  moveTaskStatus: (args: { id: string; status: TaskStatus }) => Promise<unknown>
  updateTask?: (args: { id: string; patch: Partial<Task> }) => Promise<unknown>
  createTask?: (input: NewTaskInput) => Promise<Task>
  reorderMany?: (orderedIds: string[]) => Promise<unknown>
  deleteTask: (id: string) => Promise<unknown>
}

type SortField = 'manual' | 'status' | 'due_date' | 'priority' | 'title'
type SortDirection = 'asc' | 'desc'
type EditableField = 'title' | 'description' | 'due_date' | 'priority' | 'categories'

const STATUS_ORDER: Record<Task['status'], number> = {
  uncertain: 0,
  backlog: 1,
  todo: 2,
  in_progress: 3,
  review: 4,
  financing: 5,
  funded: 6,
  done: 7,
}

const PRIORITY_ORDER: Record<Task['priority'], number> = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3,
}

const PRIORITY_LABELS_SHORT: Record<Task['priority'], string> = {
  low: 'Baixa',
  medium: 'Média',
  high: 'Alta',
  urgent: 'Urgente',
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

const UNGROUPED_DROPPABLE_ID = 'lista-todas'

function droppableIdForSection(projectId: string | null): string {
  return `lista-projeto-${projectId ?? 'sem-projeto'}`
}

function CategoriesCell({
  task,
  onCommit,
}: {
  task: Task
  onCommit: (categories: string[]) => void
}) {
  const [draft, setDraft] = useState('')
  const categories = task.categories ?? []

  function addFromDraft() {
    const clean = draft.trim().toLowerCase().replace(/\s+/g, '-')
    setDraft('')
    if (!clean || categories.includes(clean)) return
    onCommit([...categories, clean])
  }

  function remove(cat: string) {
    onCommit(categories.filter((c) => c !== cat))
  }

  return (
    <div
      className="flex min-w-[140px] flex-wrap items-center gap-1"
      onClick={(e) => e.stopPropagation()}
    >
      {categories.map((cat) => {
        const colors = categoryColors(cat)
        return (
          <span
            key={cat}
            className="inline-flex items-center gap-1 rounded-md border px-1.5 py-0.2 text-[10px] font-semibold"
            style={{
              color: colors.fg,
              backgroundColor: colors.bg,
              borderColor: colors.border,
            }}
          >
            {cat}
            <button
              type="button"
              onClick={() => remove(cat)}
              title={`Remover categoria ${cat}`}
              className="cursor-pointer opacity-60 transition hover:opacity-100 hover:text-red-600"
            >
              <i className="fa-solid fa-xmark text-[9px]" />
            </button>
          </span>
        )
      })}
      <input
        type="text"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',') {
            e.preventDefault()
            e.stopPropagation()
            addFromDraft()
          }
        }}
        onBlur={() => {
          if (draft.trim()) addFromDraft()
        }}
        placeholder={categories.length === 0 ? '+ categoria...' : '+'}
        title="Digite e tecle Enter (ex: ig, youtube, rpg)"
        className="w-20 bg-transparent px-1 py-0.5 text-[11px] text-foreground placeholder:text-muted-foreground/50 focus:outline-none"
      />
    </div>
  )
}

interface TaskRowProps {  task: Task
  depth: number
  childrenCount: number
  commentCount?: number
  memberOf: (id: string | null) => ProjectMember | null
  onToggleDone: (task: Task) => void
  onChangeStatus: (task: Task, status: TaskStatus) => void
  onCommitField: (taskId: string, field: EditableField, value: string | string[]) => void
  onOpen: () => void
  onUpdateStatusCorreios?: (status: StatusCorreios) => void
  projectName?: string | null
  projectColor?: string | null
  manualMode?: boolean
  dragging?: boolean
  dragRef?: React.Ref<HTMLTableRowElement>
  dragProps?: React.HTMLAttributes<HTMLTableRowElement>
  handleProps?: React.HTMLAttributes<HTMLElement> | null
}

function TaskRow({
  task,
  depth,
  childrenCount,
  commentCount = 0,
  statuses,
  currentUserId,
  onUpdateAssignees,
  onToggleDone,
  onChangeStatus,
  onCommitField,
  onOpen,
  onUpdateStatusCorreios,
  projectName,
  projectColor,
  manualMode = false,
  dragging = false,
  dragRef,
  dragProps,
  handleProps,
}: Omit<TaskRowProps, 'memberOf'> & {
  statuses?: KanbanStatusConfig[]
  currentUserId?: string
  onUpdateAssignees?: (next: string[], primary: string | null) => void
}) {
  const isChild = depth > 0
  const isDone = task.status === 'done'
  const overdue =
    !!task.due_date && !isDone && task.due_date < todayIso()

  // Status-based background colors (subtle and readable)
  const rowBgClass = isDone
    ? 'bg-emerald-500/10 dark:bg-emerald-950/20'
    : overdue
      ? 'bg-rose-500/10 dark:bg-rose-950/25'
      : task.status === 'in_progress'
        ? 'bg-[#7b68ee]/6 dark:bg-[#7b68ee]/10'
        : task.status === 'review'
          ? 'bg-amber-500/8 dark:bg-amber-950/20'
          : 'bg-transparent hover:bg-muted/40'

  const descriptionText = extractDescriptionText(task.description)

  // Inline editing local state
  const [editingField, setEditingField] = useState<EditableField | null>(null)
  const [draftValue, setDraftValue] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (editingField) {
      inputRef.current?.focus()
      inputRef.current?.select()
    }
  }, [editingField])

  function startEdit(field: EditableField, initial: string, e?: React.MouseEvent) {
    e?.stopPropagation()
    setEditingField(field)
    setDraftValue(initial)
  }

  function commitEdit() {
    if (!editingField) return
    const field = editingField
    const val = draftValue.trim()
    setEditingField(null)
    onCommitField(task.id, field, val)
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault()
      e.stopPropagation()
      commitEdit()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      setEditingField(null)
    }
  }

  return (
    <tr
      ref={dragRef}
      {...dragProps}
      onDoubleClick={onOpen}
      className={`group border-b border-border/60 transition-colors select-none ${rowBgClass} ${dragging ? 'bg-primary/10 shadow-lg' : ''}`}
    >
      {/* Drag handle (modo Manual, apenas tarefas de topo) */}
      <td className="w-8 px-1 py-2 text-center">
        {handleProps ? (
          <span
            {...handleProps}
            title="Arrastar para reordenar"
            className="inline-flex cursor-grab items-center justify-center rounded p-1 text-muted-foreground/50 transition hover:bg-muted hover:text-foreground active:cursor-grabbing"
          >
            <i className="fa-solid fa-grip-vertical text-[11px]" />
          </span>
        ) : (
          <span
            title={manualMode ? 'Subtarefas acompanham a tarefa pai' : 'Mude para a ordem Manual para arrastar e reordenar'}
            className="inline-flex items-center justify-center p-1 text-muted-foreground/25"
          >
            <i className={`fa-solid ${manualMode ? 'fa-turn-down' : 'fa-lock'} text-[10px]`} />
          </span>
        )}
      </td>
      {/* Quick Done Checkbox */}
      <td onClick={(e) => e.stopPropagation()} className="w-8 px-2 py-2 text-center">
        <button
          type="button"
          onClick={() => onToggleDone(task)}
          title={isDone ? 'Reabrir tarefa' : 'Marcar como concluída'}
          className="flex size-5 mx-auto cursor-pointer items-center justify-center rounded-full text-muted-foreground transition hover:scale-110 hover:text-emerald-600 focus:outline-none"
        >
          {isDone ? (
            <i className="fa-solid fa-circle-check text-emerald-500 text-sm" />
          ) : (
            <i className="fa-regular fa-circle text-muted-foreground/60 group-hover:text-foreground text-xs" />
          )}
        </button>
      </td>

      {/* Task Title & Inline Description with recursive indentation */}
      <td className="px-3 py-2">
        <div
          className="flex flex-col gap-0.5"
          style={{ paddingLeft: depth * 22 }}
        >
          {/* Title Row */}
          <div className="flex items-center gap-2 text-xs font-semibold">
            {isChild && (
              <span className="inline-flex items-center text-muted-foreground/70" title={`Subtarefa nível ${depth}`}>
                <i className="fa-solid fa-turn-down text-[11px]" />
                {depth > 1 && <span className="ml-0.5 text-[9px] font-mono font-bold">{depth}</span>}
              </span>
            )}

            {editingField === 'title' ? (
              <input
                ref={inputRef}
                type="text"
                value={draftValue}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => setDraftValue(e.target.value)}
                onKeyDown={handleKeyDown}
                onBlur={commitEdit}
                className="w-full rounded-md border border-[#7b68ee] bg-background px-1.5 py-0.5 text-xs font-bold text-foreground focus:outline-none shadow-xs"
              />
            ) : (
              <span
                onDoubleClick={(e) => startEdit('title', task.title, e)}
                title="2 cliques para editar o título"
                className={`cursor-pointer transition hover:text-[#7b68ee] ${
                  isDone
                    ? 'text-muted-foreground line-through'
                    : overdue
                      ? 'text-rose-600 font-bold'
                      : 'text-foreground'
                }`}
              >
                {task.title}
              </span>
            )}

            {/* Explicit Edit Icon Button */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                onOpen()
              }}
              title="Abrir painel de detalhes"
              className="flex h-5 w-5 cursor-pointer items-center justify-center rounded text-muted-foreground/40 opacity-0 transition hover:bg-muted hover:text-[#7b68ee] group-hover:opacity-100"
            >
              <i className="fa-regular fa-pen-to-square text-[11px]" />
            </button>
            <TaskCommentsBadge taskId={task.id} count={commentCount} />
          </div>

          {/* Description Row (Inline Editable on 2 Clicks) */}
          {editingField === 'description' ? (
            <input
              ref={inputRef}
              type="text"
              value={draftValue}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => setDraftValue(e.target.value)}
              onKeyDown={handleKeyDown}
              onBlur={commitEdit}
              placeholder="Digite a descrição (Enter salva)..."
              className="w-full rounded-md border border-[#7b68ee] bg-background px-1.5 py-0.5 text-[11px] text-foreground focus:outline-none shadow-xs"
            />
          ) : (
            <p
              onDoubleClick={(e) => startEdit('description', descriptionText, e)}
              title="2 cliques para editar a descrição"
              className={`line-clamp-1 cursor-pointer text-[11px] font-normal transition hover:text-foreground ${
                descriptionText
                  ? 'text-muted-foreground/80'
                  : 'text-muted-foreground/40 italic hover:text-muted-foreground'
              }`}
            >
              {descriptionText || '+ Adicionar descrição (2 cliques)...'}
            </p>
          )}

          {/* Project & Tags metadata */}
          <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
            {projectName && (
              <span
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.2 text-[9px] font-semibold"
                style={{
                  color: projectColor || '#7b68ee',
                  backgroundColor: `${projectColor || '#7b68ee'}15`,
                }}
              >
                <span
                  className="size-1.5 rounded-full"
                  style={{ backgroundColor: projectColor || '#7b68ee' }}
                />
                {projectName}
              </span>
            )}
            {(task.tags ?? []).map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center rounded-md border border-[#7b68ee]/30 bg-[#7b68ee]/10 px-1.5 py-0.2 text-[9px] font-semibold text-[#7b68ee]"
              >
                #{tag}
              </span>
            ))}
          </div>

          {/* Bloco Operacional de Pós-Venda se for um chamado */}
          {isPosVendaTask(task) && (
            <PosVendaCardBlock
              task={task}
              compact
              onUpdateStatus={onUpdateStatusCorreios}
            />
          )}
        </div>
      </td>

      {/* Assignees */}
      <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
        <AssigneePopover
          task={task}
          currentUserId={currentUserId}
          onUpdateAssignees={(next, primary) => onUpdateAssignees?.(next, primary)}
        />
      </td>

      {/* Status (Clickable Dropdown) */}
      <td onClick={(e) => e.stopPropagation()} className="px-3 py-2">
        <StatusSelect
          value={task.status}
          statuses={statuses}
          onChange={(s) => onChangeStatus(task, s)}
          ariaLabel={`Status de ${task.title}`}
          size="sm"
        />
      </td>

      {/* Categories (always visible, right after Status) */}
      <td onClick={(e) => e.stopPropagation()} className="px-3 py-2">
        <CategoriesCell
          task={task}
          onCommit={(categories) => onCommitField(task.id, 'categories', categories)}
        />
      </td>

      {/* Priority (Editable on Click or Select) */}
      <td onClick={(e) => e.stopPropagation()} className="px-3 py-2">
        <select
          value={task.priority}
          onChange={(e) => onCommitField(task.id, 'priority', e.target.value)}
          aria-label={`Prioridade de ${task.title}`}
          className="cursor-pointer rounded-md border border-border/60 bg-background px-2 py-0.5 text-xs font-semibold shadow-2xs transition hover:border-border focus:border-primary"
        >
          {TASK_PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {PRIORITY_LABELS_SHORT[p]}
            </option>
          ))}
        </select>
      </td>

      {/* Due Date (Inline Editable on 2 Clicks / Date Input) */}
      <td className="px-3 py-2">
        {editingField === 'due_date' ? (
          <DateInput
            inputRef={inputRef}
            value={draftValue}
            onChange={setDraftValue}
            onKeyDown={handleKeyDown}
            onBlur={commitEdit}
            ariaLabel="Editar data de vencimento"
            className="rounded-md border border-[#7b68ee] bg-background px-1.5 py-0.5 text-xs font-semibold text-foreground focus:outline-none shadow-xs"
          />
        ) : (
          <span
            onDoubleClick={(e) => startEdit('due_date', task.due_date ?? '', e)}
            title="2 cliques para editar data"
            className={`cursor-pointer transition hover:text-[#7b68ee] text-xs font-medium ${
              overdue
                ? 'font-bold text-rose-600'
                : task.due_date
                  ? 'text-muted-foreground'
                  : 'text-muted-foreground/40 italic'
            }`}
          >
            {task.due_date ? formatDate(task.due_date) : '— definir data —'}
          </span>
        )}
      </td>

      {/* Subtasks Count */}
      <td className="px-3 py-2 text-center text-xs text-muted-foreground">
        {childrenCount > 0 ? (
          <span className="inline-flex items-center gap-1 font-semibold">
            <i className="fa-solid fa-list-check text-[10px]" />
            {childrenCount}
          </span>
        ) : (
          '—'
        )}
      </td>
    </tr>
  )
}

interface TasksTableProps {
  rows: Array<{ task: Task; depth: number }>
  emptyMessage: string
  onToggleDone: (task: Task) => void
  onChangeStatus: (task: Task, status: TaskStatus) => void
  onCommitField: (taskId: string, field: EditableField, value: string | string[]) => void
  onOpen: (task: Task) => void
  onUpdateStatusCorreios?: (taskId: string, status: StatusCorreios) => void
  memberOf: (id: string | null) => ProjectMember | null
  countSubtasks: (task: Task) => number
  commentCounts: Map<string, number>
  projectById?: Map<string, Project>
  onSortBy: (field: SortField) => void
  currentSortField: SortField
  currentSortDir: SortDirection
  droppableId: string
  manualMode: boolean
}

function TasksTable({
  rows,
  emptyMessage,
  statuses,
  projects = [],
  folders = [],
  currentUserId,
  showProjectBadge,
  onUpdateAssignees,
  onToggleDone,
  onChangeStatus,
  onCommitField,
  onOpen,
  onUpdateStatusCorreios,
  countSubtasks,
  commentCounts,
  projectById,
  onSortBy,
  currentSortField,
  currentSortDir,
  droppableId,
  manualMode,
}: Omit<TasksTableProps, 'memberOf'> & {
  statuses?: KanbanStatusConfig[]
  projects?: Project[]
  folders?: ProjectFolder[]
  currentUserId?: string
  showProjectBadge: boolean
  onUpdateAssignees?: (taskId: string, next: string[], primary: string | null) => void
}) {
  function renderSortIcon(field: SortField) {
    if (currentSortField !== field) {
      return <i className="fa-solid fa-sort ml-1 text-[10px] opacity-40 group-hover:opacity-100" />
    }
    return (
      <i
        className={`fa-solid fa-sort-${currentSortDir === 'asc' ? 'up' : 'down'} ml-1 text-[10px] text-[#7b68ee]`}
      />
    )
  }

  return (
    <div className="overflow-x-auto">
      {/* Table Top Counter Bar */}
      <div className="flex items-center justify-between border-b border-border bg-card/60 px-4 py-2">
        <span className="text-xs font-bold text-foreground">
          {rows.length} tarefa{rows.length !== 1 ? 's' : ''}
        </span>
      </div>

      {/* Crystal-Clear, High-Contrast Table Header */}
      <table className="w-full border-collapse text-xs">
        <thead className="border-b border-border bg-slate-100 dark:bg-slate-800">
          <tr className="text-slate-800 dark:text-slate-100">
            <th className="w-8 px-1 py-2.5 text-center font-bold" title={manualMode ? 'Arrastar para reordenar' : 'Ordem Manual para reordenar'}>
              <i className={`fa-solid ${manualMode ? 'fa-grip-vertical' : 'fa-lock'} text-[10px] opacity-50`} />
              <span className="sr-only">Reordenar</span>
            </th>
            <th className="w-8 px-2 py-2.5 text-center font-bold">
              <span className="sr-only">Concluir</span>
            </th>
            <th className="px-3 py-2.5 text-left font-bold text-slate-800 dark:text-slate-100">
              <button
                type="button"
                onClick={() => onSortBy('title')}
                className="group flex items-center font-bold text-slate-800 dark:text-slate-100 hover:text-[#7b68ee] cursor-pointer"
              >
                <span>Título & Descrição</span>
                {renderSortIcon('title')}
              </button>
            </th>
            <th className="px-3 py-2.5 text-left font-bold text-slate-800 dark:text-slate-100">
              Responsável
            </th>
            <th className="px-3 py-2.5 text-left font-bold text-slate-800 dark:text-slate-100">
              <button
                type="button"
                onClick={() => onSortBy('status')}
                className="group flex items-center font-bold text-slate-800 dark:text-slate-100 hover:text-[#7b68ee] cursor-pointer"
              >
                <span>Status</span>
                {renderSortIcon('status')}
              </button>
            </th>
            <th className="px-3 py-2.5 text-left font-bold text-slate-800 dark:text-slate-100">
              Categoria
            </th>
            <th className="px-3 py-2.5 text-left font-bold text-slate-800 dark:text-slate-100">
              <button
                type="button"
                onClick={() => onSortBy('priority')}
                className="group flex items-center font-bold text-slate-800 dark:text-slate-100 hover:text-[#7b68ee] cursor-pointer"
              >
                <span>Prioridade</span>
                {renderSortIcon('priority')}
              </button>
            </th>
            <th className="px-3 py-2.5 text-left font-bold text-slate-800 dark:text-slate-100">
              <button
                type="button"
                onClick={() => onSortBy('due_date')}
                className="group flex items-center font-bold text-slate-800 dark:text-slate-100 hover:text-[#7b68ee] cursor-pointer"
              >
                <span>Vencimento</span>
                {renderSortIcon('due_date')}
              </button>
            </th>
            <th className="px-3 py-2.5 text-center font-bold text-slate-800 dark:text-slate-100">
              Subtarefas
            </th>
          </tr>
        </thead>
        <Droppable droppableId={droppableId} isDropDisabled={!manualMode}>
          {(dropProvided) => (
            <tbody ref={dropProvided.innerRef} {...dropProvided.droppableProps}>
              {rows.length === 0 && (
                <tr>
                  <td
                    colSpan={9}
                    className="py-10 text-center text-sm text-muted-foreground"
                  >
                    {emptyMessage}
                  </td>
                </tr>
              )}
              {rows.map(({ task, depth }, rowIdx) => {
                  const project =
                    showProjectBadge && task.project_id && projectById
                      ? projectById.get(task.project_id)
                      : null
                  const rowProps = {
                    task,
                    depth,
                    childrenCount: countSubtasks(task),
                    commentCount: commentCounts.get(task.id) ?? 0,
                    statuses:
                      !showProjectBadge
                        ? statuses
                        : resolveStatusesByProjectId(task.project_id, projects, folders),
                    currentUserId,
                    onUpdateAssignees: onUpdateAssignees
                      ? (next: string[], primary: string | null) =>
                          onUpdateAssignees(task.id, next, primary)
                      : undefined,
                    onToggleDone,
                    onChangeStatus,
                    onCommitField,
                    onOpen: () => onOpen(task),
                    onUpdateStatusCorreios: onUpdateStatusCorreios
                      ? (s: StatusCorreios) => onUpdateStatusCorreios(task.id, s)
                      : undefined,
                    projectName: project?.name,
                    projectColor: project?.color,
                    manualMode,
                  }
                  if (manualMode) {
                    return (
                      <Draggable key={task.id} draggableId={task.id} index={rowIdx}>
                        {(dragProvided: DraggableProvided, snapshot) => (
                          <TaskRow
                            {...rowProps}
                            dragging={snapshot.isDragging}
                            dragRef={dragProvided.innerRef}
                            dragProps={dragProvided.draggableProps}
                            handleProps={dragProvided.dragHandleProps}
                          />
                        )}
                      </Draggable>
                    )
                  }
                  return <TaskRow key={task.id} {...rowProps} />
                })}
              {dropProvided.placeholder}
            </tbody>
          )}
        </Droppable>
      </table>
    </div>
  )
}

export default function ListView({
  tasks,
  projects,
  folders = [],
  grouped,
  activeProjectId,
  statuses,
  currentUserId,
  onOpenTask,
  moveTaskStatus,
  updateTask,
  createTask,
}: ListViewProps) {
  const [sortField, setSortField] = useState<SortField>('status')
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc')
  const [collapsedProjects, setCollapsedProjects] = useState<Set<string>>(new Set())
  const [categoryFilter, setCategoryFilter] = useState<string[]>([])
  const { counts: commentCounts } = useTaskCommentCounts()
  const ctrlPressedRef = useRef(false)

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Control' || e.ctrlKey) ctrlPressedRef.current = true
    }
    function onKeyUp(e: KeyboardEvent) {
      if (e.key === 'Control' || !e.ctrlKey) ctrlPressedRef.current = false
    }
    function onBlur() {
      ctrlPressedRef.current = false
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [])

  // Trocar de projeto limpa o filtro de categoria: as categorias vêm das
  // tarefas do projeto ativo — filtro herdado de outro projeto deixa a
  // lista vazia E invisível (as chips nem renderizam pra desmarcar).
  useEffect(() => {
    setCategoryFilter([])
  }, [activeProjectId])

  const availableCategories = useMemo(() => {
    const set = new Set<string>()
    for (const task of tasks) {
      for (const cat of task.categories ?? []) set.add(cat)
    }
    return [...set].sort((a, b) => a.localeCompare(b, 'pt-BR'))
  }, [tasks])

  const filteredTasks = useMemo(() => {
    if (categoryFilter.length === 0) return tasks
    const selected = new Set(categoryFilter)
    // Family-wise: quem casa mantém ancestrais E descendentes — antes o
    // filtro era plano: pai com a categoria escondia as subtarefas sem a
    // categoria, e subtarefa que casava aparecia sem o pai.
    return filterTasksFamily(tasks, (task) =>
      (task.categories ?? []).some((cat) => selected.has(cat)),
    )
  }, [tasks, categoryFilter])

  const projectById = useMemo(
    () => new Map(projects.map((p) => [p.id, p])),
    [projects],
  )

  function toggleCollapseProject(projectId: string) {
    setCollapsedProjects((prev) => {
      const next = new Set(prev)
      if (next.has(projectId)) {
        next.delete(projectId)
      } else {
        next.add(projectId)
      }
      return next
    })
  }

  function handleSortBy(field: SortField) {
    if (sortField === field) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortField(field)
      setSortDirection('asc')
    }
  }

  function handleCommitField(taskId: string, field: EditableField, value: string | string[]) {
    if (!updateTask) return
    const patch: Partial<Task> = {}
    if (field === 'title') {
      if (!value) return
      patch.title = value as string
    } else if (field === 'description') {
      patch.description = buildSimpleLexicalJson(value as string)
    } else if (field === 'due_date') {
      patch.due_date = (value as string) || null
    } else if (field === 'priority') {
      patch.priority = value as TaskPriority
    } else if (field === 'categories') {
      patch.categories = value as string[]
    }

    void updateTask({ id: taskId, patch })
      .then(() => toast.success('Campo atualizado!'))
      .catch(() => toast.danger('Erro ao salvar alteração.'))
  }

  function handleUpdateStatusCorreios(taskId: string, status: StatusCorreios) {
    if (!updateTask) return
    void updateTask({ id: taskId, patch: { status_correios: status } })
      .then(() => toast.success('Status dos Correios atualizado.'))
      .catch(() => toast.danger('Erro ao atualizar status dos Correios.'))
  }

  // Recursive multi-level hierarchy builder
  const rows = useMemo(() => {
    const rootParents = filteredTasks.filter((task) => !task.parent_id)

    rootParents.sort((a, b) => {
      let cmp = 0
      if (sortField === 'status') {
        const idxA = statuses ? statuses.findIndex((s) => s.id === a.status) : -1
        const idxB = statuses ? statuses.findIndex((s) => s.id === b.status) : -1
        const ordA = idxA !== -1 ? idxA : (STATUS_ORDER[a.status] ?? 99)
        const ordB = idxB !== -1 ? idxB : (STATUS_ORDER[b.status] ?? 99)
        cmp = ordA - ordB
      } else if (sortField === 'priority') {
        cmp = PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]
      } else if (sortField === 'due_date') {
        const da = a.due_date ?? '9999-99-99'
        const db = b.due_date ?? '9999-99-99'
        cmp = da.localeCompare(db)
      } else if (sortField === 'title') {
        cmp = a.title.localeCompare(b.title, 'pt-BR')
      }

      if (cmp === 0) {
        cmp = a.order_index - b.order_index
      }
      return sortDirection === 'asc' ? cmp : -cmp
    })

    const all: Array<{ task: Task; depth: number }> = []

    function appendChildren(parentId: string, depth: number) {
      const children = filteredTasks
        .filter((task) => task.parent_id === parentId)
        .sort((a, b) => a.order_index - b.order_index)
      for (const child of children) {
        all.push({ task: child, depth })
        appendChildren(child.id, depth + 1)
      }
    }

    for (const parent of rootParents) {
      all.push({ task: parent, depth: 0 })
      appendChildren(parent.id, 1)
    }

    // Capture any orphan subtasks
    const addedIds = new Set(all.map((item) => item.task.id))
    for (const task of filteredTasks) {
      if (!addedIds.has(task.id)) {
        all.push({ task, depth: 0 })
        appendChildren(task.id, 1)
      }
    }

    return all
  }, [filteredTasks, sortField, sortDirection])

  const sections = useMemo(() => {
    if (!grouped) return []
    const ids = new Set(
      filteredTasks.map((task) => task.project_id).filter((id): id is string => !!id),
    )
    const list: Array<{
      project: Project | null
      sectionTasks: Array<{ task: Task; depth: number }>
    }> = projects
      .filter((project) => ids.has(project.id))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
      .map((project) => ({
        project,
        sectionTasks: rows.filter((item) => item.task.project_id === project.id),
      }))
    const orphan = rows.filter((item) => !item.task.project_id)
    if (orphan.length > 0) {
      list.push({ project: null, sectionTasks: orphan })
    }
    return list
  }, [filteredTasks, projects, grouped, rows])

  function handleToggleDone(task: Task) {
    const nextStatus: TaskStatus = task.status === 'done' ? 'todo' : 'done'
    void moveTaskStatus({ id: task.id, status: nextStatus })
      .then(() =>
        toast.success(
          task.status === 'done' ? 'Tarefa reaberta.' : 'Tarefa concluída!',
        ),
      )
      .catch(() => toast.danger('Erro ao alterar status.'))
  }

  function handleChangeStatus(task: Task, nextStatus: TaskStatus) {
    if (task.status === nextStatus) return
    const nextLabel = getStatusLabel(nextStatus, statuses)
    void moveTaskStatus({ id: task.id, status: nextStatus })
      .then(() =>
        toast.success(`Status alterado para ${nextLabel}`),
      )
      .catch(() => toast.danger('Erro ao alterar status.'))
  }

  function handleUpdateAssignees(taskId: string, next: string[], primary: string | null) {
    if (!updateTask) return
    void updateTask({
      id: taskId,
      patch: { assignees: next, assigned_to: primary },
    }).catch(() => toast.danger('Erro ao atualizar responsáveis.'))
  }

  function countSubtasks(task: Task) {
    return filteredTasks.filter((t) => t.parent_id === task.id).length
  }

  function rowsForDroppable(droppableId: string): Array<{ task: Task; depth: number }> {
    if (droppableId === UNGROUPED_DROPPABLE_ID) return rows
    const section = sections.find((s) => droppableIdForSection(s.project?.id ?? null) === droppableId)
    return section?.sectionTasks ?? []
  }

  /** Lista COMPLETA (sem filtro) de topos do escopo do droppable, na ordem
      global — base para permutar os slots dos topos visíveis no reorder. */
  function fullTopTasksForDroppable(droppableId: string): Task[] {
    let scope: Task[]
    if (droppableId === UNGROUPED_DROPPABLE_ID) {
      scope = tasks.filter((t) => !t.parent_id)
    } else {
      const section = sections.find(
        (s) => droppableIdForSection(s.project?.id ?? null) === droppableId,
      )
      const projectId = section?.project?.id ?? null
      scope = tasks.filter(
        (t) => !t.parent_id && (t.project_id ?? null) === projectId,
      )
    }
    return scope.sort(
      (a, b) =>
        a.order_index - b.order_index ||
        (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0),
    )
  }

  function handleDragEnd(result: DropResult) {
    const { source, destination, draggableId } = result
    if (!destination) return
    if (!updateTask) return

    const sourceRows = rowsForDroppable(source.droppableId)
    const draggedRow = sourceRows[source.index]
    if (!draggedRow || draggedRow.task.id !== draggableId) return
    const dragged = draggedRow.task
    const tasksById = new Map(tasks.map((t) => [t.id, t]))

    // Subtarefa: pode reordenar dentro do pai OU mover/duplicar (+Ctrl) para outra tarefa
    if (draggedRow.depth > 0) {
      const destRows = rowsForDroppable(destination.droppableId)
      const reducedDest =
        source.droppableId === destination.droppableId
          ? destRows.filter((r) => r.task.id !== dragged.id)
          : destRows

      const targetIdx = Math.min(Math.max(0, destination.index - 1), reducedDest.length - 1)
      const targetRow = reducedDest[targetIdx]
      if (!targetRow) return

      const targetParent = targetRow.task.parent_id
        ? (tasksById.get(targetRow.task.parent_id) ?? targetRow.task)
        : targetRow.task

      if (!targetParent) return
      if (isDescendantTask(targetParent.id, dragged.id, tasksById)) {
        toast.danger('Não é possível mover uma subtarefa para dentro de si mesma.')
        return
      }

      const targetProjectId = targetParent.project_id ?? dragged.project_id ?? activeProjectId
      if (ctrlPressedRef.current && createTask && targetProjectId) {
        void duplicateTaskTree(dragged, targetParent.id, targetProjectId, tasks, createTask)
          .then(() => toast.success(`Subtarefa duplicada em "${targetParent.title}".`))
          .catch(() => toast.danger('Erro ao duplicar subtarefa.'))
        return
      }

      if (targetParent.id !== dragged.parent_id) {
        const patch: Partial<Task> = { parent_id: targetParent.id }
        if (targetProjectId && targetProjectId !== dragged.project_id) {
          patch.project_id = targetProjectId
        }
        void updateTask({ id: dragged.id, patch })
          .then(() => toast.success(`Subtarefa movida para "${targetParent.title}".`))
          .catch(() => toast.danger('Erro ao mover subtarefa.'))
        return
      }

      // Mesmo pai: reordena irmãos
      if (source.index === destination.index) return
      const siblings = tasks
        .filter((t) => t.parent_id === dragged.parent_id)
        .sort((a, b) => a.order_index - b.order_index)
      const fromSibIdx = siblings.findIndex((t) => t.id === dragged.id)
      if (fromSibIdx === -1) return
      const [movedSib] = siblings.splice(fromSibIdx, 1)
      let destSibPos = 0
      for (let i = 0; i < destination.index && i < reducedDest.length; i++) {
        if (reducedDest[i].task.parent_id === dragged.parent_id) destSibPos++
      }
      siblings.splice(Math.min(destSibPos, siblings.length), 0, movedSib)
      void Promise.all(
        siblings
          .map((t, idx) => ({ t, idx }))
          .filter(({ t, idx }) => t.order_index !== idx)
          .map(({ t, idx }) => updateTask({ id: t.id, patch: { order_index: idx } })),
      ).catch(() => toast.danger('Erro ao salvar a nova ordem.'))
      return
    }

    if (source.droppableId !== destination.droppableId) {
      toast.danger('Arraste tarefas principais apenas dentro da mesma lista.')
      return
    }
    if (source.index === destination.index) return

    const visibleList = sourceRows
      .filter((r) => r.depth === 0)
      .map((r) => r.task)
    const movedIndex = visibleList.findIndex((t) => t.id === draggableId)
    if (movedIndex === -1) return
    const [moved] = visibleList.splice(movedIndex, 1)
    const reducedRows = sourceRows.filter((r) => r.task.id !== dragged.id)
    let destTopPos = 0
    for (let i = 0; i < destination.index && i < reducedRows.length; i++) {
      if (reducedRows[i].depth === 0) destTopPos++
    }
    visibleList.splice(Math.min(destTopPos, visibleList.length), 0, moved)

    const fullList = fullTopTasksForDroppable(source.droppableId)
    const next =
      fullList.length > 0
        ? applyVisibleOrderToFull(fullList, visibleList)
        : visibleList

    const updates = next
      .map((task, index) => ({ task, index }))
      .filter(({ task, index }) => task.order_index !== index)
    if (updates.length === 0) return

    void Promise.all(
      updates.map(({ task, index }) =>
        updateTask({ id: task.id, patch: { order_index: index } }),
      ),
    )
      .then(() => toast.success('Ordem atualizada!'))
      .catch((err) => {
        console.error('[hub:reorder] falha ao persistir ordem:', err)
        toast.danger('Erro ao salvar a nova ordem.')
      })
  }

  const emptyMessage =
    categoryFilter.length > 0
      ? 'Nenhuma tarefa com essa categoria.'
      : grouped
        ? 'Nenhuma tarefa por aqui.'
        : 'Nenhuma tarefa neste projeto.'

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      {/* Top Filter & Sort Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-card/40 px-4 py-2 text-xs">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-foreground">
            Ordenar por:
          </span>
          <div className="flex items-center gap-1">
            <Button
              size="sm"
              variant={sortField === 'manual' ? 'secondary' : 'outline'}
              className="h-7 px-2 text-xs rounded-md font-semibold"
              onPress={() => handleSortBy('manual')}
            >
              <i className="fa-solid fa-grip-vertical mr-1 text-[10px]" />
              Manual
            </Button>
            <Button
              size="sm"
              variant={sortField === 'status' ? 'secondary' : 'outline'}
              className="h-7 px-2 text-xs rounded-md font-semibold"
              onPress={() => handleSortBy('status')}
            >
              Status
            </Button>
            <Button
              size="sm"
              variant={sortField === 'due_date' ? 'secondary' : 'outline'}
              className="h-7 px-2 text-xs rounded-md font-semibold"
              onPress={() => handleSortBy('due_date')}
            >
              Data
            </Button>
            <Button
              size="sm"
              variant={sortField === 'priority' ? 'secondary' : 'outline'}
              className="h-7 px-2 text-xs rounded-md font-semibold"
              onPress={() => handleSortBy('priority')}
            >
              Prioridade
            </Button>
            <Button
              size="sm"
              variant={sortField === 'title' ? 'secondary' : 'outline'}
              className="h-7 px-2 text-xs rounded-md font-semibold"
              onPress={() => handleSortBy('title')}
            >
              Título
            </Button>
          </div>
        </div>

        <CategoryFilter
          available={availableCategories}
          selected={categoryFilter}
          onChange={setCategoryFilter}
        />

        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold text-muted-foreground">
            {rows.length} tarefa(s) no total
          </span>
        </div>
      </div>

      {/* Main Table Area */}
      <div className="flex-1 overflow-y-auto p-4">
        <DragDropContext onDragEnd={handleDragEnd}>
        {grouped ? (
          <div className="space-y-6">
            {sections.length === 0 && (
              <div className="rounded-md border border-border bg-background px-4 py-10 text-center text-sm text-muted-foreground shadow-2xs">
                {emptyMessage}
              </div>
            )}
            {sections.map(({ project, sectionTasks }) => {
              const projectIdKey = project?.id ?? '__sem_projeto__'
              const isCollapsed = collapsedProjects.has(projectIdKey)

              return (
                <section key={projectIdKey} className="transition-all duration-200">
                  <header
                    onClick={() => toggleCollapseProject(projectIdKey)}
                    className="mb-2 flex items-center justify-between gap-2 px-2 py-1 rounded-lg hover:bg-muted/40 cursor-pointer transition select-none group"
                  >
                    <div className="flex items-center gap-2">
                      <i
                        className={`fa-solid fa-chevron-right text-[10px] text-muted-foreground transition-transform duration-200 ${
                          isCollapsed ? '' : 'rotate-90'
                        }`}
                      />
                      <span
                        className="size-2.5 rounded-full shadow-2xs"
                        style={{ backgroundColor: project?.color ?? '#94A3B8' }}
                      />
                      <h2 className="text-xs font-bold text-foreground group-hover:text-primary transition">
                        {project?.name ?? 'Sem projeto'}
                      </h2>
                      <span className="text-[11px] text-muted-foreground">
                        ({sectionTasks.length} tarefa{sectionTasks.length !== 1 ? 's' : ''})
                      </span>
                    </div>

                    <span className="text-[10px] text-muted-foreground/60 opacity-0 group-hover:opacity-100 transition">
                      {isCollapsed ? 'Clique para expandir' : 'Clique para minimizar'}
                    </span>
                  </header>

                  {!isCollapsed && (
                    <div className="rounded-xl border border-border bg-background shadow-2xs overflow-hidden animate-in fade-in duration-150">
                      <TasksTable
                        rows={sectionTasks}
                        emptyMessage={emptyMessage}
                        statuses={statuses}
                        projects={projects}
                        folders={folders}
                        currentUserId={currentUserId}
                        showProjectBadge={!activeProjectId}
                        onUpdateAssignees={handleUpdateAssignees}
                        onToggleDone={handleToggleDone}
                        onChangeStatus={handleChangeStatus}
                        onCommitField={handleCommitField}
                        onOpen={onOpenTask}
                        onUpdateStatusCorreios={handleUpdateStatusCorreios}
                        countSubtasks={countSubtasks}
                        commentCounts={commentCounts}
                        projectById={projectById}
                        onSortBy={handleSortBy}
                        currentSortField={sortField}
                        currentSortDir={sortDirection}
                        droppableId={droppableIdForSection(project?.id ?? null)}
                        manualMode={sortField === 'manual'}
                      />
                    </div>
                  )}
                </section>
              )
            })}
          </div>
        ) : (
          <div className="rounded-md border border-border bg-background shadow-2xs overflow-hidden">
            <TasksTable
              rows={rows}
              emptyMessage={emptyMessage}
              statuses={statuses}
              projects={projects}
              folders={folders}
              currentUserId={currentUserId}
              showProjectBadge={!activeProjectId}
              onUpdateAssignees={handleUpdateAssignees}
              onToggleDone={handleToggleDone}
              onChangeStatus={handleChangeStatus}
              onCommitField={handleCommitField}
              onOpen={onOpenTask}
              onUpdateStatusCorreios={handleUpdateStatusCorreios}
              countSubtasks={countSubtasks}
              commentCounts={commentCounts}
              projectById={projectById}
              onSortBy={handleSortBy}
              currentSortField={sortField}
              currentSortDir={sortDirection}
              droppableId={UNGROUPED_DROPPABLE_ID}
              manualMode={sortField === 'manual'}
            />
          </div>
        )}
        </DragDropContext>
      </div>

      {/* Shortcuts & Quick Commands Footer */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-card/40 px-4 py-1.5 text-[11px] text-muted-foreground select-none">
        <div className="flex items-center gap-4">
          <span className="flex items-center gap-1.5">
            <kbd className="rounded border border-border bg-muted/80 px-1 py-0.5 text-[10px] font-mono shadow-2xs font-bold text-foreground">
              2 cliques no texto
            </kbd>
            <span>Editar inline (Enter salva, Esc cancela)</span>
          </span>
          <span className="flex items-center gap-1.5">
            <kbd className="rounded border border-border bg-muted/80 px-1 py-0.5 text-[10px] font-mono shadow-2xs font-bold text-foreground">
              2 cliques na linha / Lápis
            </kbd>
            <span>Abrir painel de detalhes</span>
          </span>
          <span className="flex items-center gap-1.5">
            <kbd className="rounded border border-border bg-muted/80 px-1 py-0.5 text-[10px] font-mono shadow-2xs font-bold text-foreground">
              Círculo
            </kbd>
            <span>Concluir / Reabrir</span>
          </span>
          <span className="flex items-center gap-1.5">
            <kbd className="rounded border border-border bg-muted/80 px-1 py-0.5 text-[10px] font-mono shadow-2xs font-bold text-foreground">
              Arrastar pela alça
            </kbd>
            <span>Reordenar no modo Manual</span>
          </span>
        </div>

        <div>
          <span className="text-[10px] opacity-75">
            Ordenado por:{' '}
            <strong className="text-foreground capitalize">{sortField}</strong> (
            {sortDirection === 'asc' ? 'Crescente' : 'Decrescente'})
          </span>
        </div>
      </div>
    </div>
  )
}