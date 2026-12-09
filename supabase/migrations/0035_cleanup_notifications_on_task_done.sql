-- Remove notificações de uma tarefa assim que ela for concluída.
-- Isso cobre alterações feitas pela UI, pelo Lorde Camarão e por qualquer
-- outro caminho que escreva diretamente na tabela tasks.

CREATE OR REPLACE FUNCTION public.cleanup_notifications_on_task_done()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF OLD.status IS DISTINCT FROM 'done' AND NEW.status = 'done' THEN
    DELETE FROM public.notifications
    WHERE task_id = NEW.id
       OR link = ('/task/' || NEW.id)
       OR link = ('/dashboard/task/' || NEW.id);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS cleanup_notifications_on_task_done_trigger ON public.tasks;
CREATE TRIGGER cleanup_notifications_on_task_done_trigger
  AFTER UPDATE OF status ON public.tasks
  FOR EACH ROW
  EXECUTE FUNCTION public.cleanup_notifications_on_task_done();

-- Limpa notificações antigas de tarefas que já estavam concluídas.
DELETE FROM public.notifications n
USING public.tasks t
WHERE t.status = 'done'
  AND (
    n.task_id = t.id
    OR n.link = ('/task/' || t.id)
    OR n.link = ('/dashboard/task/' || t.id)
  );
