import { useEffect, useMemo, useRef } from 'react'
import { toast } from '@heroui/react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabaseClient'
import { useAuth } from '@/hooks/useAuth'
import {
  createTask,
  deleteTask,
  fetchTasks,
  moveTaskStatus,
  updateTask,
  type NewTaskInput,
  type TaskPatch,
} from '@/lib/api/tasks'
import type { Task, TaskStatus } from '@/types/database'

export const TASK_STATUSES = [
  'uncertain',
  'backlog',
  'todo',
  'in_progress',
  'review',
  'financing',
  'funded',
  'done',
] as const

function tasksKey(showAll: boolean, userRole?: string): (string | boolean | undefined)[] {
  return ['tasks', showAll, userRole]
}

export function useTasks(showAll: boolean) {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const KEY = useMemo(() => tasksKey(showAll, user?.role), [showAll, user?.role])

  const query = useQuery({
    queryKey: KEY,
    queryFn: () => fetchTasks(showAll, user!.id, user?.role),
    enabled: !!user,
  })

  // Realtime: escuta a tabela inteira (a RLS entrega o que o usuário pode ver).
  // - Debounce: N writes seguidos (ex: reorder) geram 1 refetch, nunca N.
  // - Supressão de eco: enquanto um reorderMany local está em voo, os eventos
  //   do próprio usuário são ignorados — o cache otimista é a verdade e nenhum
  //   refetch parcial pisca na tela. O onSettled faz o invalidate final.
  // - Background: navegadores throttlam setTimeout em abas em background
  //   (Chrome: até 1x/min após ~5 min). Se a aba não está visível, marcamos
  //   o refetch como pendente e o listener de visibilitychange o executa no
  //   instante em que o usuário volta para a aba.
  const suppressRealtimeUntil = useRef(0)
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingInvalidate = useRef(false)
  useEffect(() => {
    function doInvalidate() {
      void queryClient.invalidateQueries({ queryKey: KEY })
    }
    function scheduleInvalidate() {
      if (Date.now() < suppressRealtimeUntil.current) return
      if (document.visibilityState !== 'visible') {
        pendingInvalidate.current = true
        return
      }
      if (debounceTimer.current) clearTimeout(debounceTimer.current)
      debounceTimer.current = setTimeout(doInvalidate, 600)
    }
    function onVisibilityChange() {
      if (document.visibilityState !== 'visible') return
      if (!pendingInvalidate.current) return
      if (Date.now() < suppressRealtimeUntil.current) return
      pendingInvalidate.current = false
      if (debounceTimer.current) clearTimeout(debounceTimer.current)
      doInvalidate()
    }
    const channelId = `tasks-${Math.random().toString(36).slice(2, 9)}`
    const channel = supabase
      .channel(channelId)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'tasks',
        },
        () => {
          scheduleInvalidate()
        },
      )
      .subscribe()

    document.addEventListener('visibilitychange', onVisibilityChange)

    return () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      void supabase.removeChannel(channel)
    }
  }, [KEY, queryClient])

  function setTasks(updater: (tasks: Task[]) => Task[]) {
    queryClient.setQueryData<Task[]>(KEY, (old) => updater(old ?? []))
  }

  const create = useMutation({
    mutationFn: async (input: NewTaskInput) => {
      const maxOrder =
        (query.data ?? []).reduce(
          (max, task) => Math.max(max, task.order_index),
          0,
        ) + 1
      return createTask({ ...input, order_index: maxOrder })
    },
    onSuccess: (newTask) => {
      setTasks((tasks) => [...tasks, newTask])
    },
  })

  const update = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: TaskPatch }) =>
      updateTask(id, patch),
    onMutate: async ({ id, patch }) => {
      await queryClient.cancelQueries({ queryKey: KEY })
      const previous = queryClient.getQueryData<Task[]>(KEY)
      setTasks((tasks) =>
        tasks.map((task) =>
          task.id === id
            ? { ...task, ...patch, updated_at: new Date().toISOString() }
            : task,
        ),
      )
      return { previous }
    },
    onError: (_error, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(KEY, context.previous)
      }
    },
  })

    const remove = useMutation({
    mutationFn: deleteTask,
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: KEY })
      const previous = queryClient.getQueryData<Task[]>(KEY)
      // Update otimista: remove a tarefa E suas subtarefas diretas do cache
      setTasks((tasks) =>
        tasks.filter((task) => task.id !== id && task.parent_id !== id),
      )
      return { previous }
    },
    onError: (_error, _id, context) => {
      if (context?.previous) {
        queryClient.setQueryData(KEY, context.previous)
      }
    },
    onSuccess: (result) => {
      // deleteTask retorna { error } em vez de lançar — então onError
      // nunca dispara; o feedback de falha precisa vir aqui.
      if (result.error) {
        toast.danger(`Erro ao deletar tarefa: ${result.error}`)
      }
    },
    onSettled: () => {
      // Garante que o cache reflita o banco (subtarefas deletadas em
      // cascata, mudanças de outros usuários, etc.) e limpa notificações órfãs.
      void queryClient.invalidateQueries({ queryKey: KEY })
      void queryClient.invalidateQueries({ queryKey: ['notifications'] })
    },
  })

  const move = useMutation({
    mutationFn: ({ id, status }: { id: string; status: TaskStatus }) =>
      moveTaskStatus(id, status),
    onMutate: async ({ id, status }) => {
      await queryClient.cancelQueries({ queryKey: KEY })
      const previous = queryClient.getQueryData<Task[]>(KEY)
      setTasks((tasks) => {
        const current = tasks.find((t) => t.id === id)
        let nextTasks = tasks.map((task) => {
          const affected = task.id === id || (task.parent_id === id && status === 'done')
          return affected
            ? { ...task, status, updated_at: new Date().toISOString() }
            : task
        })

        if (current?.parent_id) {
          const parentId = current.parent_id
          const parent = nextTasks.find((t) => t.id === parentId)
          const siblings = nextTasks.filter((t) => t.parent_id === parentId)
          if (siblings.length > 0) {
            // Espelho otimista de moveTaskStatus: ativa o pai na primeira
            // subtarefa concluída, mas NUNCA o conclui sozinho (regra dos
            // financiamentos — o status do pai é controlado manualmente).
            const allSiblingsDone = siblings.every((t) => t.status === 'done')
            if (!allSiblingsDone && status === 'done' && parent && (parent.status === 'todo' || parent.status === 'backlog' || parent.status === 'uncertain')) {
              nextTasks = nextTasks.map((t) =>
                t.id === parentId
                  ? { ...t, status: 'in_progress', updated_at: new Date().toISOString() }
                  : t,
              )
            } else if (status !== 'done' && parent?.status === 'done') {
              nextTasks = nextTasks.map((t) =>
                t.id === parentId
                  ? { ...t, status: 'in_progress', updated_at: new Date().toISOString() }
                  : t,
              )
            }
          }
        }
        return nextTasks
      })
      return { previous }
    },
    onError: (_error, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(KEY, context.previous)
      }
    },
  })

  const reorder = useMutation({
    mutationFn: async ({
      id,
      status,
      orderIndex,
    }: {
      id: string
      status?: TaskStatus
      orderIndex?: number
    }) => {
      const patch: TaskPatch = {}
      if (status) patch.status = status
      if (orderIndex !== undefined) patch.order_index = orderIndex
      await updateTask(id, patch)
    },
    onMutate: async ({ id, status, orderIndex }) => {
      await queryClient.cancelQueries({ queryKey: KEY })
      const previous = queryClient.getQueryData<Task[]>(KEY)
      setTasks((tasks) =>
        tasks.map((task) =>
          task.id === id
            ? {
                ...task,
                ...(status ? { status } : {}),
                ...(orderIndex !== undefined ? { order_index: orderIndex } : {}),
                updated_at: new Date().toISOString(),
              }
            : task,
        ),
      )
      return { previous }
    },
    onError: (_error, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(KEY, context.previous)
      }
    },
  })

  // Snapshot pré-mutação do reorderMany: o mutationFn roda depois do onMutate
  // (cache já otimista), então o diff de "o que mudou" usa este snapshot.
  const preReorderOrder = useRef(new Map<string, number>())

  const reorderMany = useMutation({
    mutationFn: async (orderedIds: string[]) => {
      // Só persiste linhas cuja ordem realmente mudou — evita UPDATEs em
      // tarefas intocadas (incluindo linhas legadas com dados inconsistentes
      // que derrubam o CHECK do banco mesmo sem mexer em datas).
      const changed = orderedIds
        .map((id, index) => ({ id, index }))
        .filter(({ id, index }) => preReorderOrder.current.get(id) !== index)
      await Promise.all(
        changed.map(({ id, index }) => updateTask(id, { order_index: index })),
      )
    },
    onMutate: async (orderedIds: string[]) => {
      await queryClient.cancelQueries({ queryKey: KEY })
      // Cala o eco do Realtime durante o voo + margem (cobre o debounce).
      suppressRealtimeUntil.current = Date.now() + 2500
      const previous = queryClient.getQueryData<Task[]>(KEY)
      preReorderOrder.current = new Map(
        (previous ?? []).map((t) => [t.id, t.order_index]),
      )
      const now = new Date().toISOString()
      const indexById = new Map(orderedIds.map((id, index) => [id, index]))
      setTasks((tasks) =>
        tasks.map((task) =>
          indexById.has(task.id)
            ? { ...task, order_index: indexById.get(task.id)!, updated_at: now }
            : task,
        ),
      )
      return { previous }
    },
    onError: (_error, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(KEY, context.previous)
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: KEY })
    },
  })

  return {
    tasks: query.data ?? [],
    isLoading: query.isLoading,
    error: query.error,
    createTask: create.mutateAsync,
    updateTask: update.mutateAsync,
    deleteTask: remove.mutateAsync,
    moveTaskStatus: move.mutateAsync,
    reorderTask: reorder.mutateAsync,
    reorderMany: reorderMany.mutateAsync,
    getTask: (id: string) => (query.data ?? []).find((task) => task.id === id),
    childrenOf: (id: string) =>
      (query.data ?? []).filter((task) => task.parent_id === id),
  }
}