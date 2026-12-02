-- 0034_cleanup_notifications_on_task_soft_delete.sql
-- Remove automaticamente notificações vinculadas a tarefas enviadas para a lixeira (soft delete)
-- e limpa notificações órfãs já existentes.

-- Garante que eventos DELETE no Realtime incluam user_id para os filtros dos clientes
ALTER TABLE public.notifications REPLICA IDENTITY FULL;

CREATE OR REPLACE FUNCTION public.cleanup_notifications_on_task_soft_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN
    DELETE FROM public.notifications
    WHERE task_id = NEW.id
       OR link = ('/task/' || NEW.id)
       OR link = ('/dashboard/task/' || NEW.id);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS cleanup_notifications_on_task_soft_delete_trigger ON public.tasks;
CREATE TRIGGER cleanup_notifications_on_task_soft_delete_trigger
  AFTER UPDATE OF deleted_at ON public.tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.cleanup_notifications_on_task_soft_delete();

-- Limpeza única das notificações órfãs de tarefas já enviadas para a lixeira
DELETE FROM public.notifications n
USING public.tasks t
WHERE t.deleted_at IS NOT NULL
  AND (
    n.task_id = t.id
    OR n.link = ('/task/' || t.id)
    OR n.link = ('/dashboard/task/' || t.id)
  );
