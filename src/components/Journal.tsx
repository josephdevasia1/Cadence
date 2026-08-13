import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { fmtDuration, fmtTime, relativeDay } from '../lib/time';

type Entry = Awaited<ReturnType<typeof api.journal>>['entries'][number];

const CONFIDENCE_LABEL = ['', 'Lost', 'Shaky', 'Getting there', 'Solid', 'Could teach it'];

export default function Journal() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .journal()
      .then((r) => setEntries(r.entries))
      .finally(() => setLoading(false));
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (e) =>
        e.learned.toLowerCase().includes(q) ||
        e.title.toLowerCase().includes(q) ||
        (e.subject ?? '').toLowerCase().includes(q)
    );
  }, [entries, query]);

  const totalWords = useMemo(
    () => entries.reduce((sum, e) => sum + e.learned.trim().split(/\s+/).length, 0),
    [entries]
  );

  return (
    <div className="page">
      <div className="page-sub">
        {entries.length > 0
          ? `${entries.length} entries · ${totalWords.toLocaleString()} words written`
          : 'Nothing logged yet.'}
      </div>

      {entries.length > 0 && (
        <input
          className="input"
          style={{ maxWidth: 380, marginBottom: 20 }}
          placeholder="Search what you have learned…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}

      {loading ? (
        <div className="empty-note">Loading…</div>
      ) : filtered.length === 0 ? (
        <div className="empty-note">
          {entries.length === 0
            ? 'Nothing here yet. Complete a session and write a line about what you learned — it lands here.'
            : 'No entries match that search.'}
        </div>
      ) : (
        filtered.map((e) => (
          <div key={e.id} className="journal-entry">
            <div className="when">
              <div className="d">{relativeDay(e.start_at)}</div>
              <div>{new Date(e.start_at).toLocaleDateString([], { month: 'short', day: 'numeric' })}</div>
              <div>{fmtTime(e.start_at)}</div>
            </div>
            <div>
              <div className="t">
                {e.title}
                {e.subject && <span className="tag">{e.subject}</span>}
                {e.is_makeup ? <span className="tag makeup">make-up</span> : null}
              </div>
              <div className="learned">{e.learned}</div>
              <div className="res">
                {e.resource && (
                  <>
                    {/^https?:\/\//.test(e.resource) ? (
                      <a href={e.resource} target="_blank" rel="noreferrer">
                        {e.resource}
                      </a>
                    ) : (
                      <span style={{ color: 'var(--text-faint)' }}>{e.resource}</span>
                    )}
                  </>
                )}
              </div>
              <div className="res" style={{ color: 'var(--text-faint)' }}>
                {e.focus_minutes ? `${fmtDuration(e.focus_minutes)} focused` : ''}
                {e.confidence ? ` · felt ${CONFIDENCE_LABEL[e.confidence].toLowerCase()}` : ''}
              </div>
            </div>
          </div>
        ))
      )}
    </div>
  );
}
