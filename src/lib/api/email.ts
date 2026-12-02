import { supabase } from '@/lib/supabaseClient'

/**
 * Envia e-mail imediato via Edge Function `send-email` (Resend) para os
 * responsáveis recém-atribuídos à tarefa. Best-effort: não bloqueia a UI.
 */
export async function notifyAssigneesByEmail(
  taskId: string,
  newAssigneeIds: string[],
): Promise<void> {
  if (!taskId || newAssigneeIds.length === 0) return
  try {
    const { error } = await supabase.functions.invoke('send-email', {
      body: {
        type: 'task_assigned',
        taskId,
        assigneeIds: newAssigneeIds,
      },
    })
    if (error) {
      console.warn('[hub:email] falha ao notificar responsáveis:', error.message)
    }
  } catch (err) {
    console.warn('[hub:email] erro ao chamar send-email:', err)
  }
}
