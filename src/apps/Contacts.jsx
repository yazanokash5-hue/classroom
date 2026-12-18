import { useMemo, useState } from 'react';
import { fsWrite } from '../lib/api.js';
import { Btn, Empty, Field, Modal } from '../lib/ui.jsx';
import { useKv } from '../lib/useKv.js';
import { useOS } from '../os/prefs.js';

const uid = () => Math.random().toString(36).slice(2, 9);
const empty = { name: '', email: '', phone: '', org: '', group: 'Personal', notes: '' };

export default function Contacts() {
  const os = useOS();
  const [contacts, setContacts] = useKv('contacts:items', []);
  const [q, setQ] = useState('');
  const [group, setGroup] = useState('All');
  const [sel, setSel] = useState(null);
  const [edit, setEdit] = useState(null);
  const list = Array.isArray(contacts) ? contacts : [];

  const groups = useMemo(() => ['All', ...new Set(list.map((c) => c.group || 'Personal'))], [list]);
  const filtered = useMemo(() => {
    const ql = q.trim().toLowerCase();
    return list.filter((c) => (group === 'All' || (c.group || 'Personal') === group)
      && (!ql || [c.name, c.email, c.phone, c.org].some((v) => String(v || '').toLowerCase().includes(ql))))
      .sort((a, b) => String(a.name).localeCompare(String(b.name)));
  }, [list, q, group]);

  const save = () => {
    if (!edit.name?.trim()) return;
    if (edit.id) setContacts(list.map((c) => (c.id === edit.id ? { ...edit, name: edit.name.trim() } : c)));
    else setContacts([...list, { ...edit, id: uid(), name: edit.name.trim(), createdAt: Date.now() }]);
    setSel(edit.id || null);
    setEdit(null);
  };

  const remove = (c) => {
    if (!confirm(`Delete ${c.name}?`)) return;
    setContacts(list.filter((x) => x.id !== c.id));
    if (sel?.id === c.id) setSel(null);
  };

  const exportVcf = async () => {
    const vcf = list.map((c) => ['BEGIN:VCARD', 'VERSION:3.0', `FN:${c.name || ''}`, c.org ? `ORG:${c.org}` : '', c.email ? `EMAIL:${c.email}` : '', c.phone ? `TEL:${c.phone}` : '', c.notes ? `NOTE:${c.notes.replace(/\n/g, ' ')}` : '', 'END:VCARD'].filter(Boolean).join('\r\n')).join('\r\n');
    try {
      await fsWrite('/Documents/contacts.vcf', vcf);
      os.notify({ title: 'Contacts exported', body: `/Documents/contacts.vcf (${list.length} contacts)`, icon: '👥' });
    } catch (e) { os.notify({ title: 'Export failed', body: e.message || '', icon: '⚠️' }); }
  };

  const current = sel ? list.find((c) => c.id === sel.id) : null;

  return (
    <div className="app contacts">
      <div className="app-sidebar">
        <div className="app-toolbar tight">
          <Btn kind="primary sm" onClick={() => setEdit({ ...empty })}>+ Contact</Btn>
          <Btn kind="sm" onClick={exportVcf} disabled={!list.length}>Export vCard</Btn>
        </div>
        <div className="pad"><input className="input" placeholder="Search contacts" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="app-toolbar tight wrap">
          {groups.map((g) => <button key={g} type="button" className={`chip ${group === g ? 'active' : ''}`} onClick={() => setGroup(g)}>{g}</button>)}
        </div>
        <div className="scroll-y grow">
          {!filtered.length && <div className="pad muted small">{list.length ? 'No matching contacts.' : 'No contacts yet. Add one or import via vCard in Files.'}</div>}
          {filtered.map((c) => (
            <div key={c.id} className={`list-row ${sel?.id === c.id ? 'active' : ''}`} onClick={() => setSel(c)}>
              <span className="avatar" style={{ background: '#0891b2' }}>{String(c.name || '?').slice(0, 1).toUpperCase()}</span>
              <div className="grow"><div className="ellipsis">{c.name}</div><div className="small muted ellipsis">{c.email || c.phone || c.org || c.group}</div></div>
            </div>
          ))}
        </div>
      </div>
      <div className="app-main">
        {!current ? (
          <Empty icon="👥" title="Contacts" hint="Your address book is shared with Mail for recipient suggestions and can be exported as vCard." action={<Btn kind="primary" onClick={() => setEdit({ ...empty })}>Add a contact</Btn>} />
        ) : (
          <div className="scroll pad">
            <div className="contact-head">
              <span className="avatar big" style={{ background: '#0891b2' }}>{String(current.name).slice(0, 1).toUpperCase()}</span>
              <div className="grow"><h2>{current.name}</h2><div className="muted">{current.org || current.group}</div></div>
              <Btn kind="sm" onClick={() => setEdit({ ...current })}>Edit</Btn>
              {current.email && <Btn kind="sm" onClick={() => os.openApp('mail', { to: current.email })}>✉️ Email</Btn>}
              <Btn kind="sm danger" onClick={() => remove(current)}>Delete</Btn>
            </div>
            <div className="info-grid">
              <div><span className="muted small">Email</span><div>{current.email || '—'}</div></div>
              <div><span className="muted small">Phone</span><div>{current.phone || '—'}</div></div>
              <div><span className="muted small">Organisation</span><div>{current.org || '—'}</div></div>
              <div><span className="muted small">Group</span><div>{current.group || 'Personal'}</div></div>
            </div>
            {current.notes && <div className="card pad"><span className="muted small">Notes</span><p className="pre">{current.notes}</p></div>}
          </div>
        )}
      </div>
      {edit && (
        <Modal title={edit.id ? 'Edit contact' : 'New contact'} onClose={() => setEdit(null)} footer={<><Btn onClick={() => setEdit(null)}>Cancel</Btn><Btn kind="primary" onClick={save} disabled={!edit.name?.trim()}>Save</Btn></>}>
          <div className="form-2">
            <Field label="Name"><input className="input" autoFocus value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Email"><input className="input" type="email" value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></Field>
            <Field label="Phone"><input className="input" value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></Field>
            <Field label="Organisation"><input className="input" value={edit.org} onChange={(e) => setEdit({ ...edit, org: e.target.value })} /></Field>
            <Field label="Group"><input className="input" value={edit.group} onChange={(e) => setEdit({ ...edit, group: e.target.value })} placeholder="Personal / School / Work" /></Field>
          </div>
          <Field label="Notes"><textarea className="input" rows="3" value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></Field>
        </Modal>
      )}
    </div>
  );
}
