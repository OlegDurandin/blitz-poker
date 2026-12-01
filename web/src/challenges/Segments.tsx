import { t } from './i18n';
export function Segments({ done, total = 5 }: { done: number; total?: number }) {
  return <div className="challenge-segments" role="progressbar" aria-label={t('progress')} aria-valuenow={done} aria-valuemin={0} aria-valuemax={total}>{Array.from({ length: total }, (_, i) => <span key={i} className={i < done ? 'is-filled' : ''} />)}</div>;
}
