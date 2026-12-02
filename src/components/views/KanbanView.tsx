import { useState } from 'react'
import {
  DragDropContext,
  Draggable,
  Droppable,
  type DropResult,
} from '@hello-pangea/dnd'
import { toast, Button } from '@heroui/react'
import TaskCard from '@/components/tasks/TaskCard'
import { useTaskCommentCounts } from '@/hooks/useTaskCommentCounts'
import { DEFAULT_STATUS_CONFIGS } from '@/utils/status'
import { duplicateTaskTree, isDescendantTask } from '@/utils/taskTree'
import type { ProjectMember } from '@/lib/api/members'
import type { NewTaskInput } from '@/lib/api/tasks'
import type { KanbanStatusConfig, Project, Task, TaskStatus } from '@/types/database'

interface KanbanViewProps {
  tasks: Task[]
  projectId: string | null
  projects: Project[]
  statuses?: KanbanStatusConfig[]
  currentUserId: string
  onOpenTask: (task: Task) => void
  onOpenNewTask: () => void
  moveTaskStatus: (args: { id: string; status: TaskStatus }) => Promise<unknown>
  reorderTask: (args: {
    id: string
    status?: TaskStatus
    orderIndex?: number
  }) => Promise<unknown>
  reorderMany?: (orderedIds: string[]) => Promise<unknown>
  createTask: (input: NewTaskInput) => Promise<Task>
  updateTask?: (args: { id: string; patch: Partial<Task> }) => Promise<unknown>
  memberOf?: (id: string | null) => ProjectMember | null
}

export default function KanbanView({
  tasks,
  projectId,
  projects,
  statuses,
  currentUserId,
  onOpenTask,
  onOpenNewTask,
  moveTaskStatus,
  reorderTask,
  reorderMany,
  createTask,
  updateTask,
  memberOf,
}: KanbanViewProps) {
  const [showSubtasksAsCards, setShowSubtasksAsCards] = useState(false)

  const columnsConfig = statuses && statuses.length > 0 ? statuses : DEFAULT_STATUS_CONFIGS
  const statusIdSet = new Set(columnsConfig.map((c) => c.id))
  const fallbackStatusId = columnsConfig[0]?.id ?? 'todo'

  const projectById = new Map(projects.map((project) => [project.id, project]))
  const taskById = new Map(tasks.map((task) => [task.id, task]))
  const { counts: commentCounts } = useTaskCommentCounts()

  const topLevelTasks = tasks.filter((task) => !task.parent_id)
  const displayTasks = showSubtasksAsCards ? tasks : topLevelTasks

  function effectiveStatus(task: Task): string {
    return statusIdSet.has(task.status) ? task.status : fallbackStatusId
  }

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

  function handleToggleSubtask(subtask: Task, done: boolean) {
    const nextStatus: TaskStatus = done ? 'done' : 'todo'
    void moveTaskStatus({ id: subtask.id, status: nextStatus })
      .then(() => toast.success(done ? 'Subtarefa concluída!' : 'Subtarefa reaberta.'))
      .catch(() => toast.danger('Erro ao alterar subtarefa.'))
  }

  async function handleCreateSubtask(parentId: string, title: string) {
    const parent = taskById.get(parentId)
    if (!parent || !parent.project_id) return
    try {
      await createTask({
        title,
        project_id: parent.project_id,
        parent_id: parentId,
        status: 'todo',
        assigned_to: parent.assigned_to,
      })
      toast.success('Subtarefa adicionada!')
    } catch {
      toast.danger('Erro ao criar subtarefa.')
    }
  }

  function handleMoveSubtaskToParent(subtaskId: string, targetParentId: string) {
    const subtask = taskById.get(subtaskId)
    const targetParent = taskById.get(targetParentId)
    if (!subtask || !targetParent || !updateTask) return
    if (subtask.parent_id === targetParent.id) return
    if (isDescendantTask(targetParent.id, subtask.id, taskById)) {
      toast.danger('Não é possível mover uma subtarefa para dentro de si mesma.')
      return
    }
    const patch: Partial<Task> = { parent_id: targetParent.id }
    if (targetParent.project_id && targetParent.project_id !== subtask.project_id) {
      patch.project_id = targetParent.project_id
    }
    void updateTask({ id: subtask.id, patch })
      .then(() => toast.success(`Subtarefa movida para "${targetParent.title}".`))
      .catch(() => toast.danger('Erro ao mover subtarefa.'))
  }

  function handleDuplicateSubtaskToParent(subtaskId: string, targetParentId: string) {
    const subtask = taskById.get(subtaskId)
    const targetParent = taskById.get(targetParentId)
    const targetProjectId = targetParent?.project_id ?? subtask?.project_id ?? projectId
    if (!subtask || !targetParent || !targetProjectId) return
    void duplicateTaskTree(subtask, targetParent.id, targetProjectId, tasks, createTask)
      .then(() => toast.success(`Subtarefa duplicada em "${targetParent.title}".`))
      .catch(() => toast.danger('Erro ao duplicar subtarefa.'))
  }

  function columnSorted(status: TaskStatus, source: Task[]): Task[] {
    return source
      .filter((task) => effectiveStatus(task) === status)
      .sort((a, b) => a.order_index - b.order_index)
  }

  function persistGlobalOrder(columns: Map<TaskStatus, Task[]>) {
    const orderedIds: string[] = []
    for (const col of columnsConfig) {
      for (const task of columns.get(col.id) ?? []) orderedIds.push(task.id)
    }
    if (orderedIds.length === 0) return
    const persist = reorderMany
      ? reorderMany(orderedIds)
      : Promise.all(
          orderedIds.map((id, index) =>
            reorderTask({ id, orderIndex: index }),
          ),
        )
    void (persist as Promise<unknown>).catch((err) => {
      console.error('[hub:reorder] falha ao persistir ordem:', err)
      toast.danger('Erro ao salvar a nova ordem.')
    })
  }

  function persistColumnOrder(status: string, ordered: Task[]) {
    if (ordered.length === 0) return
    const columns = new Map<TaskStatus, Task[]>()
    for (const col of columnsConfig) {
      columns.set(col.id, col.id === status ? ordered : columnSorted(col.id, displayTasks))
    }
    persistGlobalOrder(columns)
  }

  function onDragEnd(result: DropResult) {
    const { source, destination, draggableId } = result
    if (!destination) return

    const fromStatus = source.droppableId as TaskStatus
    const toStatus = destination.droppableId as TaskStatus

    if (fromStatus === toStatus && source.index === destination.index) return

    try {
      if (fromStatus === toStatus) {
        const columnTasks = columnSorted(fromStatus, displayTasks)
        const movedIndex = columnTasks.findIndex((task) => task.id === draggableId)
        if (movedIndex === -1) return
        const [moved] = columnTasks.splice(movedIndex, 1)
        columnTasks.splice(destination.index, 0, moved)
        persistColumnOrder(fromStatus, columnTasks)
      } else {
        void moveTaskStatus({ id: draggableId, status: toStatus }).then(() => {
          const destTasks = displayTasks
            .filter((task) => effectiveStatus(task) === toStatus && task.id !== draggableId)
            .sort((a, b) => a.order_index - b.order_index)
          const moved = taskById.get(draggableId)
          if (!moved) return
          destTasks.splice(destination.index, 0, { ...moved, status: toStatus })
          const columns = new Map<TaskStatus, Task[]>()
          for (const col of columnsConfig) {
            if (col.id === toStatus) columns.set(col.id, destTasks)
            else if (col.id === fromStatus)
              columns.set(
                col.id,
                displayTasks
                  .filter((task) => effectiveStatus(task) === col.id && task.id !== draggableId)
                  .sort((a, b) => a.order_index - b.order_index),
              )
            else columns.set(col.id, columnSorted(col.id, displayTasks))
          }
          persistGlobalOrder(columns)
        })
      }
    } catch (error) {
      toast.danger(
        error instanceof Error ? error.message : 'Não foi possível mover a tarefa.',
      )
    }
  }

  return (
    <div className="flex h-full flex-col bg-background select-none">
      {/* Top Toolbar in Kanban */}
      <div className="flex items-center justify-between border-b border-border bg-card/40 px-4 py-2 text-xs">
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant={showSubtasksAsCards ? 'secondary' : 'outline'}
            className="h-7 gap-1.5 px-2.5 text-xs font-medium"
            onPress={() => setShowSubtasksAsCards(!showSubtasksAsCards)}
          >
            <i className="fa-solid fa-diagram-project text-xs" />
            <span>
              {showSubtasksAsCards
                ? 'Subtarefas Separadas'
                : 'Subtarefas Agrupadas'}
            </span>
          </Button>

          <Button
            size="sm"
            variant="primary"
            className="h-7 gap-1.5 px-2.5 text-xs font-semibold bg-[#7b68ee] text-white hover:bg-[#6c5ce7]"
            onPress={onOpenNewTask}
          >
            <i className="fa-solid fa-plus text-xs" />
            <span>Nova Tarefa</span>
          </Button>

          <span className="text-[11px] text-muted-foreground">
            {displayTasks.length} cartão(ões)
          </span>
        </div>

        <div className="flex items-center gap-2">
          {projectId && (
            <button
              type="button"
              onClick={() =>
                window.dispatchEvent(
                  new CustomEvent('hub:edit-project-kanban', { detail: { projectId } }),
                )
              }
              title="Configurar colunas/status deste projeto"
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1 text-[11px] font-semibold text-foreground hover:bg-muted transition cursor-pointer"
            >
              <i className="fa-solid fa-sliders text-[10px] text-primary" />
              <span>Configurar Status</span>
            </button>
          )}
          <span className="hidden md:inline text-[11px] text-muted-foreground">
            Arraste cartões entre colunas • Arraste subtarefas entre cartões (Ctrl duplica)
          </span>
        </div>
      </div>

      {/* Board Columns Area */}
      <div className="min-h-0 flex-1 overflow-x-auto p-4">
        <DragDropContext onDragEnd={onDragEnd}>
          <div className="flex h-full gap-3.5">
            {columnsConfig.map((col) => {
              const columnTasks = columnSorted(col.id, displayTasks)

              return (
                <div
                  key={col.id}
                  className="flex h-full w-72 shrink-0 flex-col rounded-md border border-border bg-muted/30 shadow-2xs"
                >
                  {/* Column Header */}
                  <div
                    className="flex items-center gap-2 border-b border-border/80 bg-card/70 px-3 py-2.5 rounded-t-md"
                    style={{ borderTop: `3px solid ${col.color}` }}
                  >
                    <span
                      className="size-2 rounded-full shadow-2xs"
                      style={{ backgroundColor: col.color }}
                    />
                    <h2 className="text-xs font-bold text-foreground">
                      {col.label}
                    </h2>
                    <span className="ml-auto rounded-full bg-background border border-border px-2 py-0.2 text-[10px] font-bold text-muted-foreground">
                      {columnTasks.length}
                    </span>
                  </div>

                  {/* Column Droppable Area */}
                  <Droppable droppableId={col.id}>
                    {(provided, snapshot) => (
                      <div
                        ref={provided.innerRef}
                        {...provided.droppableProps}
                        className={`flex-1 space-y-2.5 overflow-y-auto p-2.5 transition-colors ${
                          snapshot.isDraggingOver ? 'bg-primary/5 rounded-md' : ''
                        }`}
                      >
                        {columnTasks.length === 0 && (
                          <div className="flex h-28 items-center justify-center rounded-md border border-dashed border-border/60 text-[11px] text-muted-foreground/70">
                            Arraste tarefas aqui
                          </div>
                        )}
                        {columnTasks.map((task, index) => {
                          const directSubtasks = tasks.filter(
                            (t) => t.parent_id === task.id,
                          )
                          const parent = task.parent_id
                            ? taskById.get(task.parent_id)
                            : null

                          return (
                            <Draggable
                              key={task.id}
                              draggableId={task.id}
                              index={index}
                            >
                              {(provided, snapshot) => (
                                <div
                                  ref={provided.innerRef}
                                  {...provided.draggableProps}
                                  {...provided.dragHandleProps}
                                  className={snapshot.isDragging ? 'opacity-90 scale-[1.02] shadow-lg' : ''}
                                >
                                  <TaskCard
                                    task={task}
                                    subtasks={directSubtasks}
                                    currentUserId={currentUserId}
                                    onOpen={onOpenTask}
                                    onToggleDone={handleToggleDone}
                                    onToggleSubtask={handleToggleSubtask}
                                    onCreateSubtask={handleCreateSubtask}
                                    onUpdateTask={updateTask}
                                    onMoveSubtaskToParent={handleMoveSubtaskToParent}
                                    onDuplicateSubtaskToParent={handleDuplicateSubtaskToParent}
                                    compact={false}
                                    parentTaskTitle={parent?.title}
                                    memberOf={memberOf}
                                    commentCount={commentCounts.get(task.id) ?? 0}
                                    project={
                                      !projectId && task.project_id
                                        ? projectById.get(task.project_id)
                                        : null
                                    }
                                  />
                                </div>
                              )}
                            </Draggable>
                          )
                        })}
                        {provided.placeholder}
                      </div>
                    )}
                  </Droppable>
                </div>
              )
            })}
          </div>
        </DragDropContext>
      </div>
    </div>
  )
}
