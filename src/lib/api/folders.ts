import { supabase } from '@/lib/supabaseClient'
import type { KanbanStatusConfig, ProjectFolder } from '@/types/database'

export async function listFolders(): Promise<ProjectFolder[]> {
  const { data, error } = await supabase
    .from('project_folders')
    .select('*')
    .order('order_index', { ascending: true })
    .order('name', { ascending: true })

  if (error) {
    console.error('listFolders error:', error)
    return []
  }
  return (data as ProjectFolder[]) ?? []
}

export interface NewFolderInput {
  name: string
  color?: string
  kanban_statuses?: KanbanStatusConfig[] | null
}

export interface UpdateFolderInput {
  id: string
  name?: string
  color?: string
  kanban_statuses?: KanbanStatusConfig[] | null
}

export async function createFolder(input: NewFolderInput): Promise<ProjectFolder> {
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) throw new Error('Sessão expirada.')

  const { data, error } = await supabase
    .from('project_folders')
    .insert({
      name: input.name.trim(),
      color: input.color || '#7b68ee',
      kanban_statuses: input.kanban_statuses ?? null,
      owner_id: user.id,
    })
    .select('*')
    .single()

  if (error) throw new Error(error.message)
  return data as ProjectFolder
}

export async function updateFolder(input: UpdateFolderInput): Promise<ProjectFolder> {
  const patch: Partial<ProjectFolder> = {}
  if (input.name !== undefined) patch.name = input.name.trim()
  if (input.color !== undefined) patch.color = input.color
  if (input.kanban_statuses !== undefined) patch.kanban_statuses = input.kanban_statuses

  const { data, error } = await supabase
    .from('project_folders')
    .update(patch)
    .eq('id', input.id)
    .select('*')
    .single()

  if (error) throw new Error(error.message)
  return data as ProjectFolder
}

export async function deleteFolder(
  id: string,
  mode: 'move_out' | 'delete_projects',
): Promise<void> {
  if (mode === 'delete_projects') {
    const { error: projErr } = await supabase
      .from('projects')
      .update({ archived: true, folder_id: null })
      .eq('folder_id', id)
    if (projErr) throw new Error(projErr.message)
  } else {
    const { error: projErr } = await supabase
      .from('projects')
      .update({ folder_id: null })
      .eq('folder_id', id)
    if (projErr) throw new Error(projErr.message)
  }

  const { error } = await supabase
    .from('project_folders')
    .delete()
    .eq('id', id)

  if (error) throw new Error(error.message)
}

export async function getFolderMemberIds(folderId: string): Promise<string[]> {
  const { data, error } = await supabase
    .from('folder_members')
    .select('user_id')
    .eq('folder_id', folderId)

  if (error) {
    console.error('Erro ao buscar membros da pasta:', error)
    return []
  }
  return (data ?? []).map((row) => row.user_id)
}

export async function setFolderMembers(folderId: string, userIds: string[]): Promise<void> {
  const { error: delError } = await supabase
    .from('folder_members')
    .delete()
    .eq('folder_id', folderId)

  if (delError) throw new Error(delError.message)

  if (userIds.length === 0) return

  const rows = userIds.map((userId) => ({
    folder_id: folderId,
    user_id: userId,
  }))

  const { error: insError } = await supabase
    .from('folder_members')
    .insert(rows)

  if (insError) throw new Error(insError.message)
}
