import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';

const eventPath = '/events/1';

export function RegistrationPanel({ event, user, busy, onAction }) {
  const { remaining, capacity, status, waiting } = event;
  const confirmed = capacity - remaining;
  return <aside className="registration panel">
    <p className="eyebrow">Reservation</p>
    <h2>{remaining > 0 ? `${remaining} seats available` : 'Workshop is full'}</h2>
    <div className="progress" role="progressbar" aria-label="Seats filled" aria-valuemin={0} aria-valuemax={capacity} aria-valuenow={confirmed}>
      <div style={{ width: `${confirmed / capacity * 100}%` }} />
    </div>
    <div className="seat-label"><span>{confirmed} of {capacity} reserved</span><span>{waiting} waitlisted</span></div>
    {status && <div className={`status ${status}`} role="status">
      <strong>{status === 'confirmed' ? '✓ Registration confirmed' : 'On the waitlist'}</strong>
      <p>{status === 'confirmed' ? 'Your seat is reserved. See you at the workshop!' : 'You will be promoted automatically when a seat becomes available.'}</p>
    </div>}
    {user ? <button className={status ? 'secondary action' : 'primary action'} disabled={busy} onClick={onAction}>
      {busy ? 'Please wait…' : status === 'confirmed' ? 'Cancel registration' : status === 'waitlisted' ? 'Leave waitlist' : remaining ? 'Register for workshop' : 'Join waitlist'}
    </button> : <a className="primary action" href="#sign-in">Sign in to register</a>}
  </aside>;
}

export default function App() {
  const [event, setEvent] = useState(null);
  const [user, setUser] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [roster, setRoster] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef(0);
  const refresh = useCallback(async () => {
    const id = ++requestId.current;
    try {
      const [session, details] = await Promise.all([api('/session'), api(eventPath)]);
      const [users, attendees] = await Promise.all([
        session.demoLogin ? api('/demo/users') : [],
        details.is_organizer ? api(eventPath + '/attendees') : []
      ]);
      if (id !== requestId.current) return;
      setUser(session.user);
      setEvent(details);
      setAccounts(users);
      setRoster(attendees);
    } catch (err) {
      if (id === requestId.current) setError(err.message);
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [refresh]);
  async function perform(action) {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(err.message);
    } finally {
      await refresh();
      setBusy(false);
    }
  }
  function changeRegistration() {
    perform(async () => {
      if (event.status) {
        await api(eventPath + '/registrations/me', { method: 'DELETE' });
        setEvent(current => ({ ...current, status: null }));
      } else {
        const result = await api(eventPath + '/registrations', { method: 'POST' });
        setEvent(current => ({ ...current, status: result.status }));
      }
    });
  }
  return <>
    <header className="site-header">
      <a className="brand" href="/"><span className="brand-icon">C</span> Campus<span className="brand-accent">Events</span></a>
      <div className="header-user">{user ? <><span>{user.name}</span><button className="text-button" disabled={busy} onClick={() => perform(() => api('/session', { method: 'DELETE' }))}>Sign out</button></> : <span>Student community</span>}</div>
    </header>
    <main className="container mx-auto">
      <div className="page-heading"><div><p className="eyebrow">Campus activities</p><h1>Upcoming workshop</h1></div><button className="text-button" disabled={busy || loading} onClick={() => { setError(''); refresh(); }}>↻ Refresh</button></div>
      {error && <div role="alert" className="error">{error}</div>}
      {loading && <p>Loading workshop…</p>}
      {event && <div className="event-grid">
        <article className="panel event">
          <div className="event-cover">
            <div className="cover-content"><span>INNOVATION LAB / WORKSHOP</span><strong>Build.<br/>Learn.<br/>Connect.</strong></div>
            <div className="cover-art" aria-hidden="true"><span>&lt;</span><span>/</span><span>&gt;</span></div>
          </div>
          <div className="event-body"><p className="eyebrow">Hands-on workshop</p><h2>{event.title}</h2>
            <p className="description">Join fellow students for a practical introduction to building web applications. Bring your laptop and get ready to learn by doing.</p>
            <dl className="details"><div><dt>Date & time</dt><dd>{new Date(event.starts_at).toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' })}</dd></div><div><dt>Location</dt><dd>{event.venue}</dd></div><div><dt>Capacity</dt><dd>{event.capacity} students</dd></div></dl>
          </div>
        </article>
        <RegistrationPanel event={event} user={user} busy={busy} onAction={changeRegistration}/>
      </div>}
      {!user && accounts.length > 0 && <section className="panel account-panel" id="sign-in">
        <p className="eyebrow">Local demo</p><h2>Choose your account</h2><p>Use another browser profile to test registrations with separate students.</p>
        <div className="account-grid">{accounts.map(account => <button key={account.id} className="account" disabled={busy} onClick={() => perform(() => api('/session', { method: 'POST', body: JSON.stringify({ userId: account.id }) }))}>
          <span className="avatar">{account.name[0]}</span><span><strong>{account.name}</strong><small>{account.id === 1 ? 'Organizer' : 'Student'}</small></span><span className="arrow">→</span>
        </button>)}</div>
      </section>}
      {event?.is_organizer && <section className="panel roster">
        <div className="roster-heading"><div><p className="eyebrow">Organizer dashboard</p><h2>Confirmed attendees</h2></div><span className="count">{roster.length} attendees</span></div>
        {roster.length ? <div className="table-wrap"><table><thead><tr><th>Name</th><th>Email</th></tr></thead><tbody>{roster.map(person => <tr key={person.email}><td>{person.name}</td><td>{person.email}</td></tr>)}</tbody></table></div> : <p className="description">No confirmed attendees yet.</p>}
      </section>}
      <footer>CampusEvents · Student workshops and activities</footer>
    </main>
  </>;
}
