import type { NewTaskInput } from '@/lib/api/tasks'
import type { Task } from '@/types/database'

/** Verifica se `candidateId` é igual ou descendente de `ancestorId`. */
export function isDescendantTask(
  candidateId: string,
  ancestorId: string,
  tasksById: Map<string, Task>,
): boolean {
  let currId: string | null | undefined = candidateId
  let guard = 0
  while (currId && guard < 30) {
    if (currId === ancestorId) return true
    currId = tasksById.get(currId)?.parent_id ?? null
    guard++
  }
  return false
}

/**
 * Duplica uma tarefa (e recursivamente todas as suas subtarefas) dentro de
 * `targetParentId` no projeto `targetProjectId`.
 */
export async function duplicateTaskTree(
  sourceTask: Task,
  targetParentId: string | null,
  targetProjectId: string,
  allTasks: Task[],
  createTask: (input: NewTaskInput) => Promise<Task>,
): Promise<Task> {
  const createdRoot = await createTask({
    title: sourceTask.title,
    project_id: targetProjectId,
    parent_id: targetParentId,
    status: sourceTask.status,
    priority: sourceTask.priority,
    assigned_to: sourceTask.assigned_to ?? null,
    assignees: sourceTask.assignees ?? null,
    start_date: sourceTask.start_date ?? null,
    due_date: sourceTask.due_date ?? null,
    estimated_hours: sourceTask.estimated_hours ?? null,
    description: sourceTask.description ?? null,
    tags: sourceTask.tags ?? null,
    categories: sourceTask.categories ?? null,
  })

  const directChildren = allTasks
    .filter((t) => t.parent_id === sourceTask.id)
    .sort((a, b) => a.order_index - b.order_index)

  for (const child of directChildren) {
    await duplicateTaskTree(child, createdRoot.id, targetProjectId, allTasks, createTask)
  }

  return createdRoot
}
