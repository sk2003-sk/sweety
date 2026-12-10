import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Activity, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, CalendarDays, ChartNoAxesColumnIncreasing,
  Check, ClipboardList, Coffee, Droplets, LayoutDashboard, LogOut, Moon, Pencil,
  Plus, Sun, Sunrise, Trash2, X } from 'lucide-react';
import { slots, today } from '../server/domain.js';
import './style.css';

const slotIcons = [Sunrise, Coffee, Sun, Moon];
const periods = { daily: 'Daily', monthToDate: 'Month to date', monthly: 'Previous month' };
const format = (date, options) => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...options }).format(new Date(date));
const fullDate = (date) => format(date, { day: 'numeric', month: 'long', year: 'numeric' });

async function api(path, method = 'GET', body) {
  let response;
  try {
    response = await fetch('/api' + path, {
      method,
      ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new Error('Could not reach Sweety. Check your connection and try again.');
  }
  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.message ?? 'Something went wrong. Please try again.'), { status: response.status });
  return data;
}

function Brand() {
  return <div className="brand"><span className="brand-mark"><Activity size={23} /></span><span>Sweety</span></div>;
}

function Auth({ onLogin }) {
  const [register, setRegister] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState('');

  async function submit(event) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setError('');
    setNotice('');
    setBusy(true);
    try {
      if (register) {
        await api('/auth/register', 'POST', fields);
        setRegister(false);
        setNotice('Account created. Log in to start tracking.');
      } else {
        onLogin(await api('/auth/login', 'POST', fields));
      }
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <main className="auth-shell">
    <div className="auth-intro"><Brand /><div className="auth-art"><Droplets size={90} strokeWidth={1.2} /></div>
      <h1>Your glucose journal</h1><p>Log readings throughout the day and look back at your daily and monthly summaries.</p>
    </div>
    <div className="auth-panel">
      <h2>{register ? 'Create an account' : 'Welcome back'}</h2>
      <p>{register ? 'Set up your personal glucose journal.' : 'Log in to your glucose journal.'}</p>
      <form key={String(register)} onSubmit={submit} className="form">
        {register && <label>Name<input name="name" autoComplete="name" maxLength={100} required /></label>}
        <label>Email<input type="email" name="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
        <label>Password<input type="password" name="password" autoComplete={register ? 'new-password' : 'current-password'} minLength={8} required /></label>
        {notice && <p className="notice" role="status">{notice}</p>}
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? 'Please wait…' : register ? 'Create account' : 'Log in'} <ArrowRight size={17} /></button>
      </form>
      <p className="auth-switch">{register ? 'Already have an account?' : 'New to Sweety?'}{' '}
        <button className="link" disabled={busy} onClick={() => { setRegister(!register); setNotice(''); setError(''); }}>
          {register ? 'Log in' : 'Create an account'}
        </button>
      </p>
    </div>
  </main>;
}

function DatePicker({ date, setDate }) {
  function shift(days) {
    const next = new Date(date);
    next.setUTCDate(next.getUTCDate() + days);
    setDate(next.toISOString().slice(0, 10));
  }
  return <div className="date-picker">
    <button className="icon-button" aria-label="Previous day" disabled={date === '1000-01-01'} onClick={() => shift(-1)}><ArrowLeft size={16} /></button>
    <label><span className="sr-only">Report date</span><input type="date" value={date} min="1000-01-01" max={today()}
      onChange={(event) => { if (event.target.value && event.target.validity.valid) setDate(event.target.value); }} /></label>
    <button className="icon-button" aria-label="Next day" disabled={date >= today()} onClick={() => shift(1)}><ArrowRight size={16} /></button>
  </div>;
}

function ReadingRows({ readings, onEdit, onDelete, includeDate }) {
  return <ul className="readings">{readings.map((reading) => {
    const Icon = slotIcons[reading.slot - 1];
    return <li key={reading.id}>
      <span className={`slot-icon slot-${reading.slot}`}><Icon size={19} /></span>
      <span className="reading-label"><strong>{slots[reading.slot - 1]}</strong>
        {includeDate && <small>{fullDate(reading.date)}</small>}</span>
      <span className="reading-value"><strong>{reading.value}</strong> <small>mg/dL</small></span>
      <button className="icon-button" aria-label={`Edit ${slots[reading.slot - 1]} reading`} onClick={() => onEdit(reading)}><Pencil size={16} /></button>
      <button className="icon-button danger-icon" aria-label={`Delete ${slots[reading.slot - 1]} reading`} onClick={() => onDelete(reading)}><Trash2 size={16} /></button>
    </li>;
  })}</ul>;
}

function Stats({ report }) {
  const metrics = [
    ['Average', report.average?.toFixed(1), Activity, 'mint'],
    ['Highest', report.highest, ArrowUp, 'peach'],
    ['Lowest', report.lowest, ArrowDown, 'blue'],
    ['Readings', report.count, ClipboardList, 'sand'],
  ];
  return <div className="stats">{metrics.map(([label, value, Icon, tint]) => <div className="stat card" key={label}>
    <div className={`stat-icon ${tint}`}><Icon size={19} /></div><div className="stat-label">{label}</div>
    <div className="stat-value">{value ?? '—'} {label !== 'Readings' && value != null && <small>mg/dL</small>}</div>
  </div>)}</div>;
}

function ReadingDialog({ editor, close, save, busy, error }) {
  const dialog = useRef(null);
  const reading = editor.reading;
  useEffect(() => { dialog.current.showModal(); }, []);

  function submit(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const value = fields.get('value');
    save({ date: fields.get('date'), slot: Number(fields.get('slot')), value: value === '' ? null : Number(value) });
  }

  const deleting = editor.mode === 'delete';
  const title = deleting ? 'Delete reading?' : reading ? 'Edit reading' : 'Add reading';
  return <dialog ref={dialog} aria-labelledby="dialog-title" onCancel={(event) => { event.preventDefault(); if (!busy) close(); }}>
    <div className="dialog-title"><h2 id="dialog-title">{title}</h2><button className="icon-button" aria-label="Close dialog" disabled={busy} onClick={close}><X size={21} /></button></div>
    <form className="form" noValidate onSubmit={deleting ? (event) => { event.preventDefault(); save(); } : submit}>
      {deleting ? <p>Remove the {slots[reading.slot - 1]} reading for {fullDate(reading.date)}?</p> : <>
        <label>Date<input type="date" name="date" defaultValue={reading?.date ?? editor.date} max={today()} /></label>
        <label>Time slot<select name="slot" defaultValue={reading?.slot ?? editor.slot ?? 1}>
          {slots.map((label, index) => <option key={label} value={index + 1}>{label}</option>)}
        </select></label>
        <label>Glucose value (mg/dL)<input type="number" name="value" min="40" max="600" step="1" placeholder="e.g. 105" defaultValue={reading?.value} /></label>
      </>}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="dialog-actions"><button type="button" className="secondary" disabled={busy} onClick={close}>Cancel</button>
        <button className={deleting ? 'danger' : 'primary'} disabled={busy}>{busy ? 'Saving…' : deleting ? 'Delete reading' : 'Save reading'}</button></div>
    </form>
  </dialog>;
}

function Empty({ label }) {
  return <div className="empty"><Droplets size={25} /><strong>{label}</strong><span>Your readings will appear here when you log them.</span></div>;
}

function Dashboard({ user, onLogout }) {
  const [date, setDate] = useState(today);
  const [page, setPage] = useState('overview');
  const [period, setPeriod] = useState('daily');
  const [result, setResult] = useState(null);
  const [editor, setEditor] = useState(null);
  const [busy, setBusy] = useState(false);
  const [editorError, setEditorError] = useState('');
  const [notice, setNotice] = useState('');
  const [logoutError, setLogoutError] = useState('');
  const [revision, setRevision] = useState(0);
  const path = page === 'journal' ? '/readings' : `/reports?date=${date}`;
  const requestKey = `${path}|${revision}`;
  const current = result?.key === requestKey ? result : null;

  useEffect(() => {
    let active = true;
    api(path).then(
      (data) => { if (active) setResult({ key: requestKey, data }); },
      (error) => {
        if (!active) return;
        if (error.status === 401) onLogout();
        else setResult({ key: requestKey, error: error.message });
      },
    );
    return () => { active = false; };
  }, [path, requestKey, onLogout]);

  function open(mode, reading, slot) {
    setEditorError('');
    setNotice('');
    setEditor({ mode, reading, date, slot });
  }

  async function save(fields) {
    setBusy(true);
    setEditorError('');
    try {
      const { mode, reading } = editor;
      if (mode === 'add') await api('/readings', 'POST', fields);
      if (mode === 'edit') await api(`/readings/${reading.id}`, 'PUT', fields);
      if (mode === 'delete') await api(`/readings/${reading.id}`, 'DELETE');
      if (fields && page === 'overview') setDate(fields.date);
      setEditor(null);
      setRevision((value) => value + 1);
      setNotice(mode === 'delete' ? 'Reading deleted.' : 'Reading saved.');
    } catch (error) {
      if (error.status === 401) onLogout();
      else setEditorError(error.message);
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    try {
      await api('/auth/logout', 'POST');
      onLogout();
    } catch (error) {
      setLogoutError(error.message);
    }
  }

  const report = current?.data?.[period];
  const daily = current?.data?.daily;
  const nextSlot = slots.findIndex((_slot, index) => !daily?.readings.some((reading) => reading.slot === index + 1)) + 1;
  const list = page === 'journal' ? current?.data : daily?.readings;
  const allSlotsFilled = page === 'overview' && daily?.count === slots.length;

  return <div className="app">
    <aside className="sidebar">
      <Brand />
      <nav aria-label="Main navigation">
        <button className={page === 'overview' ? 'active' : ''} aria-current={page === 'overview' ? 'page' : undefined} onClick={() => setPage('overview')}><LayoutDashboard size={19} /> Overview</button>
        <button className={page === 'journal' ? 'active' : ''} aria-current={page === 'journal' ? 'page' : undefined} onClick={() => setPage('journal')}><ClipboardList size={19} /> Reading history</button>
      </nav>
      <div className="account">
        <span className="avatar">{user.name.charAt(0).toUpperCase()}</span><div><strong>{user.name}</strong><small>{user.email}</small></div>
      </div>
      <button className="logout" onClick={logout}><LogOut size={17} /> Log out</button>
      {logoutError && <p className="error" role="alert">{logoutError}</p>}
    </aside>

    <main className="main">
      <header className="topline"><span><Activity size={16} /> Glucose tracker</span>
        <span><CalendarDays size={16} /> {fullDate(today())}</span></header>
      <div className="content">
        <section className="hero">
          <div><h1>{page === 'overview' ? 'Glucose overview' : 'Reading history'}</h1>
            <p>{page === 'overview' ? 'Your readings and trends, one day at a time.' : 'View, update or delete your logged readings.'}</p></div>
          <button className="primary" disabled={allSlotsFilled} onClick={() => open('add', null, nextSlot || 1)}>
            {allSlotsFilled ? <Check size={18} /> : <Plus size={18} />} {allSlotsFilled ? 'All slots filled' : 'Add reading'}
          </button>
        </section>
        {notice && <div className="notice banner" role="status"><Check size={17} /> {notice}<button className="icon-button" aria-label="Dismiss notice" onClick={() => setNotice('')}><X size={15} /></button></div>}
        {page === 'overview' && <div className="report-controls">
          <div className="tabs" aria-label="Report period">{Object.entries(periods).map(([key, label]) =>
            <button key={key} aria-pressed={period === key} onClick={() => setPeriod(key)}>{label}</button>)}</div>
          <DatePicker date={date} setDate={setDate} />
        </div>}
        {!current && <p className="loading" role="status">Loading readings…</p>}
        {current?.error && <div className="error banner" role="alert">{current.error} <button className="link" onClick={() => setRevision((value) => value + 1)}>Retry</button></div>}
        {report && <>
          <div className="report-heading"><h2><ChartNoAxesColumnIncreasing size={19} /> {periods[period]} summary</h2>
            <span>{report.start === report.end ? fullDate(report.end) : `${fullDate(report.start)} – ${fullDate(report.end)}`}</span></div>
          <Stats report={report} />
          {period !== 'daily' && report.count === 0 && <div className="card"><Empty label="No readings in this period" /></div>}
        </>}
        {list && <section className="card reading-card">
          <div className="reading-header"><div><h2>{page === 'journal' ? 'All readings' : 'Daily readings'}</h2>
            <p>{page === 'journal' ? 'Newest dates first' : fullDate(date)}</p></div>
            <span className="count">{list.length}{page === 'overview' ? ' of 4 logged' : ` reading${list.length === 1 ? '' : 's'}`}</span></div>
          {list.length ? <ReadingRows readings={list} includeDate={page === 'journal'}
            onEdit={(reading) => open('edit', reading)} onDelete={(reading) => open('delete', reading)} />
            : <Empty label={page === 'journal' ? 'No readings yet' : 'No readings for this day'} />}
        </section>}
      </div>
    </main>
    {editor && <ReadingDialog editor={editor} close={() => setEditor(null)} save={save} busy={busy} error={editorError} />}
  </div>;
}

function App() {
  const [user, setUser] = useState(undefined);
  const [error, setError] = useState('');
  const logout = React.useCallback(() => setUser(null), []);
  function loadSession() {
    setError('');
    api('/auth/me').then(setUser, (failure) => {
      if (failure.status === 401) setUser(null);
      else setError(failure.message);
    });
  }
  useEffect(loadSession, []);

  if (error) return <div className="startup" role="alert">{error} <button className="link" onClick={loadSession}>Retry</button></div>;
  if (user === undefined) return <div className="startup" role="status">Loading Sweety…</div>;
  return user ? <Dashboard user={user} onLogout={logout} /> : <Auth onLogin={setUser} />;
}

createRoot(document.getElementById('root')).render(<App />);
