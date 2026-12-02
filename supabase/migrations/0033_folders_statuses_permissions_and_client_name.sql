-- 0033_folders_statuses_permissions_and_client_name.sql
-- 1. Pastas para organizar projetos (project_folders + folder_members)
-- 2. Status customizáveis de Kanban por pasta ou projeto (kanban_statuses JSONB)
-- 3. Correção do erro "Cannot coerce the result to a single JSON object" (permitir member editar projetos)
-- 4. Permissões hierárquicas para colaboradores: Pasta -> Projeto -> Tarefa
--    (remove auto-sync de assignees para project_members)
-- 5. Campo nome_cliente em tasks para triagem de pós-venda
-- 6. Remoção de enfileiramento duplicado de e-mail no trigger (envio imediato via Edge Function)

-- ============================================================
-- 1. Tabelas de Pastas e Membros de Pasta
-- ============================================================
CREATE TABLE IF NOT EXISTS public.project_folders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '#7b68ee',
  kanban_statuses JSONB DEFAULT NULL,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  order_index INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.folder_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  folder_id UUID NOT NULL REFERENCES public.project_folders(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(folder_id, user_id)
);

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS folder_id UUID REFERENCES public.project_folders(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS kanban_statuses JSONB DEFAULT NULL;

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS nome_cliente TEXT;

CREATE INDEX IF NOT EXISTS idx_projects_folder_id ON public.projects(folder_id);
CREATE INDEX IF NOT EXISTS idx_folder_members_folder_id ON public.folder_members(folder_id);
CREATE INDEX IF NOT EXISTS idx_folder_members_user_id ON public.folder_members(user_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.project_folders TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.folder_members TO authenticated;

ALTER TABLE public.project_folders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.folder_members ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- 2. Relaxar CHECK de status em tasks para suportar status customizados
-- ============================================================
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON c.conrelid = t.oid
    JOIN pg_namespace n ON t.relnamespace = n.oid
    WHERE n.nspname = 'public'
      AND t.relname = 'tasks'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%status%'
      AND pg_get_constraintdef(c.oid) NOT ILIKE '%status_correios%'
  LOOP
    EXECUTE format('ALTER TABLE public.tasks DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'tasks_status_non_empty' AND conrelid = 'public.tasks'::regclass
  ) THEN
    ALTER TABLE public.tasks
      ADD CONSTRAINT tasks_status_non_empty CHECK (length(trim(status)) > 0);
  END IF;
END $$;

-- ============================================================
-- 3. Remover trigger de auto-sync que promovia colaborador da tarefa para o projeto inteiro
-- ============================================================
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT tg.tgname
    FROM pg_trigger tg
    JOIN pg_proc p ON tg.tgfoid = p.oid
    WHERE tg.tgrelid = 'public.tasks'::regclass
      AND NOT tg.tgisinternal
      AND p.proname = 'sync_task_assignees_to_project_members'
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON public.tasks', r.tgname);
  END LOOP;
END $$;

-- ============================================================
-- 4. Funções auxiliares de permissão hierárquica (Pasta -> Projeto -> Tarefa)
-- ============================================================
CREATE OR REPLACE FUNCTION public.can_collaborator_access_project_full(p_project_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.project_members pm
    WHERE pm.project_id = p_project_id AND pm.user_id = p_user_id
  )
  OR EXISTS (
    SELECT 1
    FROM public.projects p
    JOIN public.folder_members fm ON fm.folder_id = p.folder_id
    WHERE p.id = p_project_id AND fm.user_id = p_user_id
  );
$$;

CREATE OR REPLACE FUNCTION public.can_collaborator_see_project(p_project_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT public.can_collaborator_access_project_full(p_project_id, p_user_id)
  OR EXISTS (
    SELECT 1 FROM public.tasks t
    WHERE t.project_id = p_project_id
      AND t.deleted_at IS NULL
      AND (t.assigned_to = p_user_id OR p_user_id = ANY(t.assignees))
  );
$$;

CREATE OR REPLACE FUNCTION public.can_collaborator_see_folder(p_folder_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.folder_members fm
    WHERE fm.folder_id = p_folder_id AND fm.user_id = p_user_id
  )
  OR EXISTS (
    SELECT 1 FROM public.projects p
    WHERE p.folder_id = p_folder_id
      AND p.archived = false
      AND public.can_collaborator_see_project(p.id, p_user_id)
  );
$$;

GRANT EXECUTE ON FUNCTION public.can_collaborator_access_project_full(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_collaborator_see_project(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_collaborator_see_folder(UUID, UUID) TO authenticated;

-- ============================================================
-- 5. RLS para project_folders e folder_members
-- ============================================================
DROP POLICY IF EXISTS project_folders_select ON public.project_folders;
CREATE POLICY project_folders_select ON public.project_folders
  FOR SELECT TO authenticated
  USING (
    public.is_admin_or_member()
    OR public.can_collaborator_see_folder(id, auth.uid())
  );

DROP POLICY IF EXISTS project_folders_insert ON public.project_folders;
CREATE POLICY project_folders_insert ON public.project_folders
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin_or_member());

DROP POLICY IF EXISTS project_folders_update ON public.project_folders;
CREATE POLICY project_folders_update ON public.project_folders
  FOR UPDATE TO authenticated
  USING (public.is_admin_or_member())
  WITH CHECK (public.is_admin_or_member());

DROP POLICY IF EXISTS project_folders_delete ON public.project_folders;
CREATE POLICY project_folders_delete ON public.project_folders
  FOR DELETE TO authenticated
  USING (public.is_admin_or_member());

DROP POLICY IF EXISTS folder_members_select ON public.folder_members;
CREATE POLICY folder_members_select ON public.folder_members
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS folder_members_insert ON public.folder_members;
CREATE POLICY folder_members_insert ON public.folder_members
  FOR INSERT TO authenticated
  WITH CHECK (public.is_admin_or_member());

DROP POLICY IF EXISTS folder_members_update ON public.folder_members;
CREATE POLICY folder_members_update ON public.folder_members
  FOR UPDATE TO authenticated
  USING (public.is_admin_or_member())
  WITH CHECK (public.is_admin_or_member());

DROP POLICY IF EXISTS folder_members_delete ON public.folder_members;
CREATE POLICY folder_members_delete ON public.folder_members
  FOR DELETE TO authenticated
  USING (public.is_admin_or_member());

-- ============================================================
-- 6. RLS para projects (corrige erro ao editar projeto de outro dono + visibilidade de colaborador)
-- ============================================================
DROP POLICY IF EXISTS projects_select ON public.projects;
DROP POLICY IF EXISTS projects_select_all ON public.projects;
DROP POLICY IF EXISTS projects_select_access ON public.projects;
CREATE POLICY projects_select_access ON public.projects
  FOR SELECT TO authenticated
  USING (
    public.is_admin_or_member()
    OR (archived = false AND public.can_collaborator_see_project(id, auth.uid()))
  );

DROP POLICY IF EXISTS projects_update ON public.projects;
DROP POLICY IF EXISTS projects_update_team ON public.projects;
CREATE POLICY projects_update_team ON public.projects
  FOR UPDATE TO authenticated
  USING (public.is_admin_or_member())
  WITH CHECK (public.is_admin_or_member());

DROP POLICY IF EXISTS projects_delete ON public.projects;
DROP POLICY IF EXISTS projects_delete_team ON public.projects;
CREATE POLICY projects_delete_team ON public.projects
  FOR DELETE TO authenticated
  USING (public.is_admin_or_member());

-- ============================================================
-- 7. RLS para tasks (Pasta -> Projeto -> Tarefa + subtarefas)
-- ============================================================
DROP POLICY IF EXISTS tasks_select ON public.tasks;
DROP POLICY IF EXISTS tasks_select_all ON public.tasks;
DROP POLICY IF EXISTS tasks_select_access ON public.tasks;
CREATE POLICY tasks_select_access ON public.tasks
  FOR SELECT TO authenticated
  USING (
    public.is_admin_or_member()
    OR (project_id IS NOT NULL AND public.can_collaborator_access_project_full(project_id, auth.uid()))
    OR assigned_to = auth.uid()
    OR auth.uid() = ANY(assignees)
    OR (
      parent_id IS NOT NULL
      AND public.is_collaborator_task_visible(parent_id, auth.uid())
    )
  );

DROP POLICY IF EXISTS tasks_insert ON public.tasks;
DROP POLICY IF EXISTS tasks_insert_all ON public.tasks;
DROP POLICY IF EXISTS tasks_insert_access ON public.tasks;
CREATE POLICY tasks_insert_access ON public.tasks
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_admin_or_member()
    OR (project_id IS NOT NULL AND public.can_collaborator_access_project_full(project_id, auth.uid()))
    OR assigned_to = auth.uid()
    OR auth.uid() = ANY(assignees)
    OR (
      parent_id IS NOT NULL
      AND public.is_collaborator_task_visible(parent_id, auth.uid())
    )
  );

DROP POLICY IF EXISTS tasks_update ON public.tasks;
DROP POLICY IF EXISTS tasks_update_all ON public.tasks;
DROP POLICY IF EXISTS tasks_update_access ON public.tasks;
CREATE POLICY tasks_update_access ON public.tasks
  FOR UPDATE TO authenticated
  USING (
    public.is_admin_or_member()
    OR (project_id IS NOT NULL AND public.can_collaborator_access_project_full(project_id, auth.uid()))
    OR assigned_to = auth.uid()
    OR auth.uid() = ANY(assignees)
    OR (
      parent_id IS NOT NULL
      AND public.is_collaborator_task_visible(parent_id, auth.uid())
    )
  )
  WITH CHECK (
    public.is_admin_or_member()
    OR (project_id IS NOT NULL AND public.can_collaborator_access_project_full(project_id, auth.uid()))
    OR assigned_to = auth.uid()
    OR auth.uid() = ANY(assignees)
    OR (
      parent_id IS NOT NULL
      AND public.is_collaborator_task_visible(parent_id, auth.uid())
    )
  );

-- ============================================================
-- 8. Atualizar notify_task_assigned para manter apenas notificação in-app
--    (e-mail imediato é enviado via Edge Function send-email)
-- ============================================================
CREATE OR REPLACE FUNCTION public.notify_task_assigned()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_assignee UUID;
  v_assignees_list UUID[];
BEGIN
  v_assignees_list := COALESCE(NEW.assignees, ARRAY[]::UUID[]);
  IF NEW.assigned_to IS NOT NULL AND NOT (NEW.assigned_to = ANY(v_assignees_list)) THEN
    v_assignees_list := array_append(v_assignees_list, NEW.assigned_to);
  END IF;

  IF array_length(v_assignees_list, 1) IS NULL THEN
    RETURN NEW;
  END IF;

  FOREACH v_assignee IN ARRAY v_assignees_list
  LOOP
    IF v_assignee <> auth.uid() THEN
      IF TG_OP = 'INSERT'
         OR (OLD.assignees IS NULL OR NOT (v_assignee = ANY(OLD.assignees)))
         OR (OLD.assigned_to IS DISTINCT FROM v_assignee) THEN
        INSERT INTO public.notifications (user_id, type, content, link, task_id)
        VALUES (
          v_assignee,
          'task_assigned',
          'Você foi atribuído à tarefa "' || NEW.title || '"',
          '/task/' || NEW.id,
          NEW.id
        );
      END IF;
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$;
