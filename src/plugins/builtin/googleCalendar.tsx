/**
 * Built-in plugin: Google Calendar.
 *
 * Connects to Google Calendar with OAuth (Google Identity Services token
 * model) and shows upcoming events in a right-sidebar panel and as a tile.
 * The access token is kept in memory only; the client id is saved in the
 * plugin's config. Read-only scope.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarDays, ExternalLink, Loader2, LogOut, RefreshCw, Settings as SettingsIcon } from 'lucide-react';
import type { PluginContext, PluginDefinition, PluginTileProps } from '../api';

const SCOPE = 'https://www.googleapis.com/auth/calendar.readonly';
const GIS_SRC = 'https://accounts.google.com/gsi/client';
const API = 'https://www.googleapis.com/calendar/v3';

export interface CalendarEvent {
  id: string;
  title: string;
  /** ISO start (dateTime or date for all-day). */
  start: string;
  end: string;
  allDay: boolean;
  location?: string;
  url?: string;
  calendar?: string;
}

interface TokenState {
  token: string;
  expiresAt: number;
}

/** Load the Google Identity Services script once. */
let gisPromise: Promise<void> | null = null;
function loadGis(): Promise<void> {
  if (gisPromise) return gisPromise;
  gisPromise = new Promise<void>((resolve, reject) => {
    if ((window as unknown as { google?: unknown }).google) {
      resolve();
      return;
    }
    const s = document.createElement('script');
    s.src = GIS_SRC;
    s.async = true;
    s.defer = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Could not load Google Identity Services. Check your connection.'));
    document.head.appendChild(s);
  });
  return gisPromise;
}

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface TokenClient {
  requestAccessToken(override?: { prompt?: string }): void;
}

interface GoogleOAuth2 {
  initTokenClient(config: { client_id: string; scope: string; callback: (resp: TokenResponse) => void; error_callback?: (err: { type?: string; message?: string }) => void }): TokenClient;
  revoke(token: string, done?: () => void): void;
}

function googleOAuth(): GoogleOAuth2 | null {
  const g = (window as unknown as { google?: { accounts?: { oauth2?: GoogleOAuth2 } } }).google;
  return g?.accounts?.oauth2 ?? null;
}

/** Request a read-only calendar access token using the saved client id. */
export async function requestCalendarToken(clientId: string): Promise<TokenState> {
  if (!clientId.trim()) throw new Error('Add your Google OAuth client ID in the plugin settings first.');
  await loadGis();
  const oauth = googleOAuth();
  if (!oauth) throw new Error('Google Identity Services did not initialise.');
  return new Promise<TokenState>((resolve, reject) => {
    const client = oauth.initTokenClient({
      client_id: clientId.trim(),
      scope: SCOPE,
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(new Error(resp.error_description || resp.error || 'Google did not return a token.'));
          return;
        }
        resolve({ token: resp.access_token, expiresAt: Date.now() + (resp.expires_in ?? 3600) * 1000 });
      },
      error_callback: (err) => reject(new Error(err.message || err.type || 'Google sign-in was cancelled.')),
    });
    client.requestAccessToken({ prompt: '' });
  });
}

/** Fetch upcoming events from the primary calendar. */
export async function fetchUpcomingEvents(token: string, max = 10, signal?: AbortSignal): Promise<CalendarEvent[]> {
  const timeMin = new Date().toISOString();
  const params = new URLSearchParams({
    timeMin,
    maxResults: String(max),
    singleEvents: 'true',
    orderBy: 'startTime',
  });
  const res = await fetch(`${API}/calendars/primary/events?${params.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal,
  });
  if (res.status === 401) throw new Error('Your Google session expired. Reconnect to refresh it.');
  if (!res.ok) throw new Error(`Google Calendar error ${res.status}: ${(await res.text()).slice(0, 160)}`);
  const data = (await res.json()) as { items?: GoogleEvent[] };
  return (data.items ?? []).map(toEvent);
}

interface GoogleEvent {
  id?: string;
  summary?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  location?: string;
  htmlLink?: string;
}

function toEvent(e: GoogleEvent): CalendarEvent {
  const allDay = !!e.start?.date && !e.start?.dateTime;
  return {
    id: e.id ?? Math.random().toString(36).slice(2),
    title: e.summary || '(No title)',
    start: e.start?.dateTime ?? e.start?.date ?? '',
    end: e.end?.dateTime ?? e.end?.date ?? '',
    allDay,
    location: e.location,
    url: e.htmlLink,
  };
}

/** Format an event's time for display. */
export function formatEventTime(ev: CalendarEvent, now = new Date()): string {
  // All-day events come as a bare "YYYY-MM-DD"; parse as a local date so they don't shift a day in other timezones.
  const start = ev.allDay && /^\d{4}-\d{2}-\d{2}$/.test(ev.start) ? new Date(`${ev.start}T00:00:00`) : new Date(ev.start);
  if (Number.isNaN(start.getTime())) return '';
  const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const day = sameDay(start, now) ? 'Today' : sameDay(start, tomorrow) ? 'Tomorrow' : start.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  if (ev.allDay) return `${day} · All day`;
  const time = start.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return `${day} · ${time}`;
}

/** Shared calendar state hook: token, events, loading and errors. */
function useCalendar(ctx: PluginContext) {
  const clientId = ctx.getConfig<string>('clientId', '');
  const [token, setToken] = useState<TokenState | null>(null);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const refresh = useCallback(
    async (t: TokenState | null = token) => {
      if (!t) return;
      abortRef.current?.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setLoading(true);
      setError(null);
      try {
        const list = await fetchUpcomingEvents(t.token, ctx.getConfig<number>('maxEvents', 8), ctrl.signal);
        setEvents(list);
      } catch (e) {
        if ((e as Error).name !== 'AbortError') setError(e instanceof Error ? e.message : String(e));
      } finally {
        setLoading(false);
      }
    },
    [ctx, token],
  );

  const connect = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      const t = await requestCalendarToken(clientId);
      setToken(t);
      await refresh(t);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setLoading(false);
    }
  }, [clientId, refresh]);

  const disconnect = useCallback(() => {
    if (token) googleOAuth()?.revoke(token.token);
    setToken(null);
    setEvents([]);
    setError(null);
  }, [token]);

  useEffect(() => () => abortRef.current?.abort(), []);

  return { clientId, token, events, loading, error, connect, disconnect, refresh };
}

function CalendarView({ ctx, compact }: { ctx: PluginContext; compact?: boolean }) {
  const cal = useCalendar(ctx);
  const openSettings = () => {
    // Ask the host to open this plugin's settings page.
    window.dispatchEvent(new CustomEvent('synapse:open-plugin-settings', { detail: { id: ctx.id } }));
  };

  if (!cal.token) {
    return (
      <div className={`gcal gcal-connect${compact ? ' compact' : ''}`}>
        <div className="gcal-hero">
          <CalendarDays size={26} />
        </div>
        <div className="gcal-connect-title">Connect Google Calendar</div>
        <div className="gcal-connect-text">See your upcoming classes, placements and exams next to your notes. Synapse only reads your calendar.</div>
        {cal.error && (
          <div className="gcal-error" role="alert">
            {cal.error}
          </div>
        )}
        <div className="gcal-connect-actions">
          <button type="button" className="btn btn-sm btn-primary" onClick={() => void cal.connect()} disabled={cal.loading}>
            {cal.loading ? <Loader2 size={13} className="mmd-spin" /> : <CalendarDays size={13} />} {cal.loading ? 'Connecting…' : 'Connect'}
          </button>
          <button type="button" className="btn btn-sm" onClick={openSettings} title="Set your Google OAuth client ID">
            <SettingsIcon size={13} /> Setup
          </button>
        </div>
        {!cal.clientId && <div className="gcal-hint">No client ID saved yet — open Setup to add one.</div>}
      </div>
    );
  }

  return (
    <div className={`gcal${compact ? ' compact' : ''}`}>
      <div className="gcal-toolbar">
        <span className="gcal-toolbar-title">Upcoming</span>
        <button type="button" className="icon-btn" onClick={() => void cal.refresh()} title="Refresh events" aria-label="Refresh events">
          {cal.loading ? <Loader2 size={14} className="mmd-spin" /> : <RefreshCw size={14} />}
        </button>
        <button type="button" className="icon-btn" onClick={cal.disconnect} title="Disconnect Google Calendar" aria-label="Disconnect">
          <LogOut size={14} />
        </button>
      </div>
      {cal.error && (
        <div className="gcal-error" role="alert">
          {cal.error}
        </div>
      )}
      {!cal.loading && !cal.error && cal.events.length === 0 && <div className="gcal-empty">Nothing coming up. Enjoy the quiet.</div>}
      <ul className="gcal-list">
        {cal.events.map((ev) => (
          <li key={ev.id} className={`gcal-event${ev.allDay ? ' all-day' : ''}`}>
            <span className="gcal-event-dot" />
            <div className="gcal-event-main">
              <div className="gcal-event-title">{ev.title}</div>
              <div className="gcal-event-time">{formatEventTime(ev)}</div>
              {ev.location && <div className="gcal-event-loc">{ev.location}</div>}
            </div>
            {ev.url && (
              <a className="gcal-event-link" href={ev.url} target="_blank" rel="noreferrer" title="Open in Google Calendar">
                <ExternalLink size={13} />
              </a>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function CalendarTileBody({ ctx, tile, update, editing }: PluginTileProps & { ctx: PluginContext }) {
  const [titleDraft, setTitleDraft] = useState(tile.title ?? 'Calendar');
  useEffect(() => setTitleDraft(tile.title ?? 'Calendar'), [tile.title]);
  const commit = () => {
    const next = titleDraft.trim() || 'Calendar';
    if (next !== (tile.title ?? 'Calendar')) update({ title: next });
  };
  return (
    <div className="gcal-tile" onPointerDown={(e) => e.stopPropagation()}>
      {editing && (
        <div className="gcal-tile-edit">
          <input
            className="settings-input"
            value={titleDraft}
            onChange={(e) => setTitleDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            }}
            aria-label="Calendar tile title"
          />
        </div>
      )}
      <CalendarView ctx={ctx} compact />
    </div>
  );
}

/** The plugin definition. */
export const googleCalendarPlugin: PluginDefinition = {
  id: 'google-calendar',
  name: 'Google Calendar',
  version: '1.0.0',
  author: 'Synapse',
  description: 'Show upcoming Google Calendar events in a sidebar panel and on the canvas. Read-only.',
  source: 'builtin',
  defaultEnabled: false,
  settings: [
    {
      key: 'clientId',
      label: 'Google OAuth client ID',
      description: 'Create an OAuth 2.0 Web client in Google Cloud Console, enable the Google Calendar API, and add your app origin (e.g. http://localhost:5173) as an authorised JavaScript origin.',
      type: 'text',
      placeholder: '1234567890-abc.apps.googleusercontent.com',
      default: '',
    },
    {
      key: 'maxEvents',
      label: 'Events to show',
      description: 'How many upcoming events to fetch.',
      type: 'number',
      min: 1,
      max: 30,
      step: 1,
      default: 8,
    },
    {
      key: 'addTile',
      label: 'Add the “Calendar” tile type',
      description: 'Lets you place a calendar tile on the canvas.',
      type: 'toggle',
      default: true,
    },
  ],
  activate(ctx) {
    ctx.registerPanel({
      id: 'google-calendar',
      label: 'Calendar',
      icon: <CalendarDays size={13} />,
      render: () => <CalendarView ctx={ctx} />,
    });
    if (ctx.getConfig('addTile', true)) {
      ctx.registerTileType({
        type: 'calendar',
        label: 'Calendar',
        hint: 'Upcoming Google Calendar events',
        icon: <CalendarDays size={14} />,
        dot: 'rose',
        defaultSize: { w: 320, h: 300 },
        create: () => ({ title: 'Calendar' }),
        render: (props) => <CalendarTileBody ctx={ctx} {...props} />,
      });
    }
  },
};

