// Edge Function: envio de e-mail via Resend (direto ou notificação imediata de atribuição).
// A chave RESEND_API_KEY vive apenas nas variáveis de ambiente do Supabase —
// nunca é exposta ao frontend.
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { json, handleOptions } from '../_shared/cors.ts'

const FROM = 'Hub - Editora Luz Negra <no-reply@hub.luznegra.com.br>'
const APP_URL = 'https://hub.luznegra.com.br'
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

async function sendResendEmail(
  apiKey: string,
  to: string,
  subject: string,
  html: string,
): Promise<{ ok: boolean; id?: string; error?: string; status: number }> {
  const text = html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/?[^>]+(>|$)/g, '').trim()
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ from: FROM, to, subject, html, text }),
  })
  const data = (await res.json().catch(() => ({}))) as { id?: string; message?: string }
  if (!res.ok) {
    return { ok: false, error: data.message ?? 'Falha ao enviar o e-mail.', status: res.status }
  }
  return { ok: true, id: data.id, status: res.status }
}

Deno.serve(async (req) => {
  const options = handleOptions(req)
  if (options) return options

  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader?.startsWith('Bearer ')) {
      return json({ success: false, error: 'Não autorizado.' }, 401)
    }

    const token = authHeader.replace('Bearer ', '')

    const admin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
      { auth: { autoRefreshToken: false, persistSession: false } },
    )

    const { data: caller } = await admin.auth.getUser(token)
    if (!caller.user) return json({ success: false, error: 'Não autorizado.' }, 401)

    const apiKey = Deno.env.get('RESEND_API_KEY')
    if (!apiKey) {
      return json({ success: false, error: 'RESEND_API_KEY não configurada.' }, 500)
    }

    const body = (await req.json()) as {
      type?: 'task_assigned'
      taskId?: string
      assigneeIds?: string[]
      to?: string
      subject?: string
      html?: string
    }

    // Modo 1: Notificação imediata de atribuição de tarefa
    if (body.type === 'task_assigned') {
      const taskId = body.taskId
      const assigneeIds = Array.isArray(body.assigneeIds) ? body.assigneeIds : []
      if (!taskId || assigneeIds.length === 0) {
        return json({ success: true, sent: 0 })
      }

      const { data: task } = await admin
        .from('tasks')
        .select('id, title, project_id, due_date')
        .eq('id', taskId)
        .maybeSingle()

      if (!task) {
        return json({ success: false, error: 'Tarefa não encontrada.' }, 404)
      }

      let projectName: string | null = null
      if (task.project_id) {
        const { data: proj } = await admin
          .from('projects')
          .select('name')
          .eq('id', task.project_id)
          .maybeSingle()
        projectName = proj?.name ?? null
      }

      const { data: callerProfile } = await admin
        .from('profiles')
        .select('full_name, username')
        .eq('id', caller.user.id)
        .maybeSingle()

      const callerName = callerProfile?.full_name || callerProfile?.username || 'Alguém da equipe'
      const taskUrl = `${APP_URL}/task/${task.id}`
      const dueStr = task.due_date
        ? String(task.due_date).split('-').reverse().join('/')
        : null

      const html = [
        '<div style="font-family:sans-serif;max-width:540px;margin:0 auto;color:#1e293b;">',
        '<h2 style="margin:0 0 12px;color:#5b46e5;">Você foi atribuído a uma tarefa no Hub</h2>',
        `<p style="margin:0 0 8px;"><strong>${escapeHtml(callerName)}</strong> colocou você como responsável pela tarefa:</p>`,
        `<div style="padding:14px 16px;border-radius:10px;background:#f8fafc;border:1px solid #e2e8f0;margin:12px 0;">`,
        `<div style="font-size:16px;font-weight:700;color:#0f172a;margin-bottom:6px;">${escapeHtml(task.title)}</div>`,
        projectName ? `<div style="font-size:13px;color:#475569;">Projeto: <strong>${escapeHtml(projectName)}</strong></div>` : '',
        dueStr ? `<div style="font-size:13px;color:#475569;margin-top:2px;">Prazo: <strong>${escapeHtml(dueStr)}</strong></div>` : '',
        '</div>',
        `<p style="margin:18px 0;"><a href="${taskUrl}" style="display:inline-block;padding:10px 18px;border-radius:8px;background:#7b68ee;color:#ffffff;text-decoration:none;font-weight:600;">Abrir tarefa no Hub</a></p>`,
        `<p style="font-size:12px;color:#64748b;">Link direto: <a href="${taskUrl}">${taskUrl}</a></p>`,
        '</div>',
      ].join('')

      const subject = `Nova tarefa atribuída: ${task.title}`
      let sent = 0

      for (const uid of assigneeIds) {
        if (!uid || uid === caller.user.id) continue
        const { data: userRes } = await admin.auth.admin.getUserById(uid)
        const email = userRes?.user?.email
        if (!email || !EMAIL_REGEX.test(email)) continue
        const res = await sendResendEmail(apiKey, email, subject, html)
        if (res.ok) sent++
        else console.error('send-email task_assigned error:', uid, res.error)
      }

      return json({ success: true, sent })
    }

    // Modo 2: Envio direto padrão
    const { to, subject, html } = body
    if (!to || !EMAIL_REGEX.test(to)) {
      return json({ success: false, error: 'Informe um e-mail de destino válido.' }, 400)
    }
    if (!subject) {
      return json({ success: false, error: 'O assunto é obrigatório.' }, 400)
    }
    if (!html) {
      return json({ success: false, error: 'A mensagem é obrigatória.' }, 400)
    }

    const res = await sendResendEmail(apiKey, to, subject, html)
    if (!res.ok) {
      console.error('resend error:', res.status, res.error)
      return json(
        { success: false, error: res.error ?? 'Falha ao enviar o e-mail.' },
        res.status >= 500 ? 502 : 400,
      )
    }

    return json({ success: true, id: res.id })
  } catch (err) {
    console.error('send-email error:', err)
    return json(
      { success: false, error: err instanceof Error ? err.message : 'Erro interno.' },
      500,
    )
  }
})
