import { useMemo, useState } from 'react';
import { Activity, BarChart3, Flame, Play, Target, TrendingUp } from 'lucide-react';
import { useStore } from '../store/store';
import { MATURITY_KEYS, reviewActivity, reviewForecast, studyOverview, topicStats, type MaturityKey, type TopicStat } from '../lib/stats';
import { pagesWithTag } from '../lib/tags';

const RANGES = [7, 14, 30] as const;

const MATURITY_META: Record<MaturityKey, { label: string; color: string; hint: string }> = {
  new: { label: 'New', color: 'var(--slate)', hint: 'Never studied' },
  learning: { label: 'Learning', color: 'var(--rose)', hint: 'Lapsed and waiting to be relearned' },
  young: { label: 'Young', color: 'var(--amber)', hint: 'Studied, interval under 3 weeks' },
  mature: { label: 'Mature', color: 'var(--green)', hint: 'Interval of 3 weeks or more' },
};

function pct(n: number): string {
  return `${Math.round(n * 100)}%`;
}

/** Progress, forecast and topic charts for the study dashboard's side column. */
export function StudyStats() {
  const ws = useStore((s) => s.ws);
  const startQuiz = useStore((s) => s.startQuiz);
  const [range, setRange] = useState<(typeof RANGES)[number]>(14);
  const [showAllTags, setShowAllTags] = useState(false);
  const now = Date.now();

  const overview = useMemo(() => studyOverview(ws, now), [ws, now]);
  const activity = useMemo(() => reviewActivity(ws, range, now), [ws, range, now]);
  const forecast = useMemo(() => reviewForecast(ws.cards, ws.questions ?? [], 7, now), [ws.cards, ws.questions, now]);
  const topics = useMemo(() => topicStats(ws, now), [ws, now]);

  const maxReviews = Math.max(1, ...activity.map((d) => d.reviews));
  const maxForecast = Math.max(1, ...forecast.map((d) => d.count));
  const hasActivity = overview.reviews > 0;
  const m = overview.maturity;

  const studyTopic = (topic: TopicStat) => {
    const ids = new Set<string>();
    for (const tag of topic.tags) for (const p of pagesWithTag(ws.pages, tag)) ids.add(p.id);
    if (ids.size === 0) return;
    startQuiz(null, 'all', { pageIds: [...ids], label: topic.name });
  };

  const renderTopic = (t: TopicStat) => (
    <div key={t.id} className="stats-topic" title={`${t.name}: ${t.maturity.total} cards · ${t.due} due · ${t.reviews} reviews${t.accuracy !== null ? ` · ${pct(t.accuracy)} correct` : ''}`}>
      <div className="stats-topic-head">
        <span className="stats-topic-dot" style={{ background: t.color }} />
        <span className="stats-topic-name">{t.name}</span>
        <span className="stats-topic-count">{t.maturity.total}</span>
        {t.due > 0 && <span className="study-pill due">{t.due} due</span>}
        <button type="button" className="stats-topic-study" disabled={t.maturity.total === 0} onClick={() => studyTopic(t)} title={`Study ${t.name}`} aria-label={`Study ${t.name}`}>
          <Play size={10} />
        </button>
      </div>
      <div className="stats-topic-bar" role="img" aria-label={`${t.name} mastery ${pct(t.mastery)}`}>
        {MATURITY_KEYS.map((k) =>
          t.maturity[k] > 0 ? <span key={k} className={`stats-seg seg-${k}`} style={{ width: `${(t.maturity[k] / Math.max(1, t.maturity.total)) * 100}%` }} /> : null,
        )}
      </div>
      <div className="stats-topic-meta">
        <span>{t.maturity.total === 0 ? 'No cards yet' : `${pct(t.mastery)} mastered`}</span>
        {t.accuracy !== null && <span>{pct(t.accuracy)} correct</span>}
      </div>
    </div>
  );

  const visibleTags = showAllTags ? topics.tags : topics.tags.slice(0, 6);
  const hiddenTags = topics.tags.length - visibleTags.length;

  return (
    <>
      <div className="study-side-card stats-card">
        <div className="study-side-title">
          <TrendingUp size={12} /> Progress
        </div>
        <div className="stats-tiles">
          <div className="stats-tile" title="Consecutive days with at least one review">
            <Flame size={13} className="stats-tile-icon flame" />
            <strong>{overview.streak}</strong>
            <span>day streak</span>
          </div>
          <div className="stats-tile" title="Reviews on record">
            <Activity size={13} className="stats-tile-icon" />
            <strong>{overview.reviews}</strong>
            <span>reviews</span>
          </div>
          <div className="stats-tile" title="Share of graded reviews that weren't “Again”">
            <Target size={13} className="stats-tile-icon" />
            <strong>{overview.accuracy !== null ? pct(overview.accuracy) : '—'}</strong>
            <span>correct</span>
          </div>
          <div className="stats-tile" title="Average mastery across all cards">
            <BarChart3 size={13} className="stats-tile-icon" />
            <strong>{pct(overview.mastery)}</strong>
            <span>mastered</span>
          </div>
        </div>

        <div className="stats-range" role="group" aria-label="Activity range">
          {RANGES.map((r) => (
            <button key={r} type="button" className={`stats-range-btn${range === r ? ' active' : ''}`} onClick={() => setRange(r)} aria-pressed={range === r}>
              {r}d
            </button>
          ))}
        </div>
        <div className="stats-activity" role="img" aria-label={`Reviews per day over the last ${range} days`}>
          {activity.map((d, i) => {
            const total = d.reviews;
            const legacy = total - d.logged;
            const showLabel = range <= 14 || i % 5 === 0 || i === activity.length - 1;
            return (
              <div key={d.key} className={`stats-activity-col${d.key === activity[activity.length - 1].key ? ' today' : ''}`} title={`${d.label}: ${total} review${total === 1 ? '' : 's'}${d.logged > 0 ? ` · ${d.passed} passed · ${d.again} again` : ''}`}>
                <div className="stats-activity-track">
                  {total > 0 && (
                    <div className="stats-activity-stack" style={{ height: `${Math.max(4, (total / maxReviews) * 100)}%` }}>
                      {d.again > 0 && <span className="stats-activity-again" style={{ flexGrow: d.again }} />}
                      {legacy > 0 && <span className="stats-activity-legacy" style={{ flexGrow: legacy }} />}
                      {d.passed > 0 && <span className="stats-activity-passed" style={{ flexGrow: d.passed }} />}
                    </div>
                  )}
                </div>
                <span className="stats-activity-label">{showLabel ? (range <= 7 ? d.weekday.slice(0, 1) : d.day) : ''}</span>
              </div>
            );
          })}
        </div>
        <div className="stats-legend">
          <span><i className="stats-key passed" /> Passed</span>
          <span><i className="stats-key again" /> Again</span>
          {activity.some((d) => d.reviews > d.logged) && <span><i className="stats-key legacy" /> Earlier reviews</span>}
        </div>
        {!hasActivity && <div className="stats-empty">Grade a few cards and your daily reviews will chart here.</div>}
      </div>

      <div className="study-side-card stats-card">
        <div className="study-side-title">Card maturity</div>
        <div className="stats-maturity-bar" role="img" aria-label="Cards by maturity">
          {m.total === 0 ? (
            <span className="stats-seg seg-empty" style={{ width: '100%' }} />
          ) : (
            MATURITY_KEYS.map((k) => (m[k] > 0 ? <span key={k} className={`stats-seg seg-${k}`} style={{ width: `${(m[k] / m.total) * 100}%` }} title={`${MATURITY_META[k].label}: ${m[k]}`} /> : null))
          )}
        </div>
        <div className="stats-maturity-legend">
          {MATURITY_KEYS.map((k) => (
            <div key={k} className="stats-maturity-row" title={MATURITY_META[k].hint}>
              <i className={`stats-key ${k}`} />
              <span>{MATURITY_META[k].label}</span>
              <strong>{m[k]}</strong>
            </div>
          ))}
        </div>
      </div>

      <div className="study-side-card stats-card">
        <div className="study-side-title">Next 7 days</div>
        <div className="stats-forecast" role="img" aria-label="Reviews due over the next 7 days">
          {forecast.map((d, i) => (
            <div key={d.start} className={`stats-forecast-col${i === 0 ? ' today' : ''}`} title={`${d.label}: ${d.count} review${d.count === 1 ? '' : 's'}${d.overdue > 0 ? ` (${d.overdue} overdue)` : ''}`}>
              <span className="stats-forecast-count">{d.count > 0 ? d.count : ''}</span>
              <div className="stats-forecast-track">
                {d.count > 0 && <div className="stats-forecast-bar" style={{ height: `${Math.max(8, (d.count / maxForecast) * 100)}%` }} />}
              </div>
              <span className="stats-forecast-label">{i === 0 ? 'Today' : d.weekday.slice(0, 2)}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="study-side-card stats-card">
        <div className="study-side-title">Topics</div>
        {topics.groups.length === 0 && topics.tags.length === 0 && !topics.untagged && <div className="stats-empty">Tag your pages to see progress by topic.</div>}
        {topics.groups.length > 0 && (
          <div className="stats-topic-section">
            <div className="stats-topic-heading">Tag groups</div>
            {topics.groups.map(renderTopic)}
          </div>
        )}
        {topics.tags.length > 0 && (
          <div className="stats-topic-section">
            {topics.groups.length > 0 && <div className="stats-topic-heading">Other tags</div>}
            {visibleTags.map(renderTopic)}
            {hiddenTags > 0 && (
              <button type="button" className="stats-more" onClick={() => setShowAllTags(true)}>
                Show {hiddenTags} more tag{hiddenTags === 1 ? '' : 's'}
              </button>
            )}
            {showAllTags && topics.tags.length > 6 && (
              <button type="button" className="stats-more" onClick={() => setShowAllTags(false)}>
                Show fewer
              </button>
            )}
          </div>
        )}
        {topics.untagged && topics.untagged.maturity.total > 0 && (
          <div className="stats-topic-section">
            <div className="stats-topic-heading">No tags</div>
            {renderTopic(topics.untagged)}
          </div>
        )}
      </div>
    </>
  );
}
