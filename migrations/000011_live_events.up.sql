-- Live updates, phase 2 (milestones F7, architecture section 9.6). Each
-- change to a task, a comment, a dependency link, or an agent job sends a
-- short notice on the channel taskify_live when its transaction commits.
-- Every replica LISTENs and passes the notices to its Server-Sent Events
-- streams (internal/live). A notice names what changed, never its content.
-- PostgreSQL drops a notice that no session listens for, so the triggers
-- cost little when no stream is open.

CREATE FUNCTION taskify_live_task() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    t tasks%ROWTYPE;
BEGIN
    IF TG_OP = 'DELETE' THEN
        t := OLD;
    ELSE
        t := NEW;
    END IF;
    PERFORM pg_notify('taskify_live', json_build_object(
        'kind', 'task', 'tenant_id', t.tenant_id, 'id', t.id,
        'version', t.version, 'deleted', TG_OP = 'DELETE')::text);
    RETURN NULL;
END;
$$;

CREATE TRIGGER tasks_live_insert_delete
    AFTER INSERT OR DELETE ON tasks
    FOR EACH ROW EXECUTE FUNCTION taskify_live_task();

-- An update that writes the same row again sends nothing.
CREATE TRIGGER tasks_live_update
    AFTER UPDATE ON tasks
    FOR EACH ROW WHEN (OLD.* IS DISTINCT FROM NEW.*)
    EXECUTE FUNCTION taskify_live_task();

-- A comment, or one end of a dependency link, changes the task that it is
-- on. The task's row gives the tenant and the version. When the task itself
-- is being deleted (a cascade), the task's own notice is enough.
CREATE FUNCTION taskify_live_task_of(p_task_id UUID) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
    t RECORD;
BEGIN
    SELECT tenant_id, id, version INTO t FROM tasks WHERE id = p_task_id;
    IF FOUND THEN
        PERFORM pg_notify('taskify_live', json_build_object(
            'kind', 'task', 'tenant_id', t.tenant_id, 'id', t.id,
            'version', t.version, 'deleted', false)::text);
    END IF;
END;
$$;

CREATE FUNCTION taskify_live_comment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM taskify_live_task_of(NEW.task_id);
    RETURN NULL;
END;
$$;

CREATE TRIGGER task_comments_live
    AFTER INSERT ON task_comments
    FOR EACH ROW EXECUTE FUNCTION taskify_live_comment();

CREATE FUNCTION taskify_live_dependency() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    d task_dependencies%ROWTYPE;
BEGIN
    IF TG_OP = 'DELETE' THEN
        d := OLD;
    ELSE
        d := NEW;
    END IF;
    PERFORM taskify_live_task_of(d.task_id);
    PERFORM taskify_live_task_of(d.depends_on_task_id);
    RETURN NULL;
END;
$$;

CREATE TRIGGER task_dependencies_live
    AFTER INSERT OR DELETE ON task_dependencies
    FOR EACH ROW EXECUTE FUNCTION taskify_live_dependency();

-- user_id is the person a job without a task is for (a morning brief), so
-- that only that person and admins get its notice (contract/RULES.md R7.7).
CREATE FUNCTION taskify_live_agent_job() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_notify('taskify_live', json_build_object(
        'kind', 'agent_job', 'tenant_id', NEW.tenant_id, 'id', NEW.id,
        'task_id', NEW.task_id, 'agent_type', NEW.agent_type, 'status', NEW.status::text,
        'user_id', CASE WHEN NEW.task_id IS NULL THEN NEW.input_context->>'user_id' END)::text);
    RETURN NULL;
END;
$$;

CREATE TRIGGER agent_jobs_live_insert
    AFTER INSERT ON agent_jobs
    FOR EACH ROW EXECUTE FUNCTION taskify_live_agent_job();

CREATE TRIGGER agent_jobs_live_status
    AFTER UPDATE ON agent_jobs
    FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
    EXECUTE FUNCTION taskify_live_agent_job();
