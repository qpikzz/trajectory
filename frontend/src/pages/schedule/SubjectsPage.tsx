import { useEffect, useState } from 'react'
import { Button, Card, Skeleton } from '../../components/ui'
import { useI18n } from '../../i18n/useI18n'
import { Link } from '../../router/Link'
import { listSubjects, subjectPath, type Subject } from './api'
import { Field, ManualForm } from './ManualForms'

export function SubjectsPage() {
  const { t } = useI18n()
  const [subjects, setSubjects] = useState<Subject[] | null>(null)
  const [editing, setEditing] = useState<string>()
  const [revision, setRevision] = useState(0)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    listSubjects(controller.signal).then((items) => {
      if (controller.signal.aborted) return
      setSubjects(items)
      setFailed(false)
    }).catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  }, [revision])

  const refresh = () => setRevision((value) => value + 1)
  const saved = () => { setEditing(undefined); refresh() }
  const editor = (subject?: Subject) => (
    <ManualForm path={subjectPath} record={subject} onSaved={saved}
      onCancel={subject && (() => setEditing(undefined))}
      payload={(data) => ({ name: data.get('name'), priority_weight: Number(data.get('weight')) })}>
      <Field label={t('schedule.subjectName')} name="name" required maxLength={120} defaultValue={subject?.name} />
      <Field label={t('schedule.weight')} name="weight" type="number" required min={1} max={5}
        defaultValue={subject?.priority_weight ?? 3} />
    </ManualForm>
  )

  return <div className="study-page study-subjects">
    <header className="study-heading flex flex-wrap items-center justify-between gap-3">
      <h1 className="type-h2 text-ink">{t('app.sections.subjects')}</h1>
      <Link to="/plan" className="focus-ring type-button text-teal-500">{t('schedule.planTitle')}</Link>
    </header>
    <Card className="study-panel space-y-3 border border-border">
      <h2 className="type-h3 text-ink">{t('schedule.addSubject')}</h2>
      {editor()}
    </Card>
    {failed && <div role="alert" className="space-y-2 type-body-sm text-error">
      <p>{t('schedule.error')}</p>
      <Button variant="secondary" size="sm" onClick={refresh}>{t('schedule.retry')}</Button>
    </div>}
    {!subjects && !failed && <Skeleton className="h-16 w-full" />}
    {subjects?.length === 0 && <p className="study-empty type-body-sm text-ink-2">{t('schedule.noSubjects')}</p>}
    {subjects?.map((subject) => <Card key={subject.id} className="study-panel study-subject space-y-3 border border-border">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="break-all type-h3 text-ink">{subject.name}</h2>
          <p className="type-caption text-ink-2">{t('schedule.weightValue', { value: subject.priority_weight })}</p>
        </div>
        {editing !== subject.id && <Button variant="secondary" size="sm"
          aria-label={t('schedule.editNamed', { name: subject.name })} onClick={() => setEditing(subject.id)}>
          {t('schedule.edit')}
        </Button>}
      </div>
      {editing === subject.id && editor(subject)}
    </Card>)}
  </div>
}
