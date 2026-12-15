import { Icon } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { Link } from '../../router/Link'
import { formatClock, taskDone } from '../app/home-api'
import type { Task } from '../plan/api'

export function TaskList({ tasks, zone }: { tasks: Task[]; zone: string }) {
  const { t, locale } = useI18n()
  return <ul className="divide-y divide-border-subtle">
    {tasks.map(task => {
      const done = taskDone(task.status)
      const icon = task.kind === 'practice' ? 'code' : task.kind === 'review' ? 'undo' :
        task.kind === 'check' ? 'knowledgeCheck' : task.kind === 'rest' ? 'moon' : 'subjects'
      return <li key={task.id}>
        <Link to="/plan" className="focus-ring flex items-center gap-3 py-3 hover:text-teal-500">
          <span className={'grid size-10 shrink-0 place-items-center rounded-md bg-bg-raised ' + (done ? 'text-success' : 'text-teal-500')}>
            <Icon name={done ? 'check' : icon} />
          </span>
          <div className="min-w-0 flex-1 wrap-anywhere">
            <p className="type-body-sm font-semibold">{task.title ?? task.subject_name ?? t('plan.untitled')}</p>
            <p className="type-caption text-ink-2">
              {task.subject_name && task.title ? task.subject_name + ' · ' : ''}
              {formatClock(task.starts_at, zone, locale)}–{formatClock(task.ends_at, zone, locale)}
            </p>
          </div>
          <span className={'type-caption font-semibold ' + (done ? 'text-success' : 'text-ink-2')}>
            {done ? t('dashboard.today.statusDone') : t('dashboard.today.minutes', { count: task.estimated_minutes })}
          </span>
        </Link>
      </li>
    })}
  </ul>
}
