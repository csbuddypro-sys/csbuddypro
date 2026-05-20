import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';

export default function ContactDetailPage() {
  const { id } = useParams();
  const [contact, setContact] = useState<any>(null);
  const [timeline, setTimeline] = useState<any[]>([]);

  useEffect(() => {
    const load = async () => {
      const res = await fetch(`/api/contacts/${id}`);
      const data = await res.json();
      if (res.ok) {
        setContact(data);
        const activityRes = await fetch(`/api/accounts/${data.accountId}/activity`);
        const activity = await activityRes.json();
        setTimeline(Array.isArray(activity) ? activity.filter((a: any) => a.type === 'contact') : []);
      }
    };
    load();
  }, [id]);

  if (!contact) return <div className="p-6 text-zinc-500">Loading contact...</div>;

  return (
    <div className="space-y-6 pb-12">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold text-brand-ink">{contact.name}</h1>
        <div className="flex gap-2">
          <Link to="/contacts" className="px-3 py-2 border border-zinc-200 rounded-lg">Back</Link>
          <Link to={`/contacts/${contact.id}/edit`} className="px-3 py-2 bg-primary text-white rounded-lg">Edit</Link>
        </div>
      </div>
      <div className="grid lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-white border border-zinc-200 rounded-2xl p-5 space-y-2">
          <h2 className="font-semibold text-zinc-900">Contact Info</h2>
          <p><span className="text-zinc-500">Email:</span> {contact.email || '—'}</p>
          <p><span className="text-zinc-500">Phone:</span> {contact.phone || '—'}</p>
          <p><span className="text-zinc-500">Designation:</span> {contact.designation || '—'}</p>
          <p><span className="text-zinc-500">Persona:</span> {contact.personaName || '—'}</p>
          <p><span className="text-zinc-500">Role:</span> {contact.contactType}</p>
          <Link to={`/accounts/${contact.accountId}`} className="text-primary underline text-sm">Linked Account: {contact.accountName}</Link>
        </div>
        <div className="bg-white border border-zinc-200 rounded-2xl p-5">
          <h2 className="font-semibold text-zinc-900 mb-3">Activity Timeline</h2>
          <div className="space-y-2">
            {timeline.length === 0 && <p className="text-sm text-zinc-500">No contact activity yet.</p>}
            {timeline.map((item) => (
              <div key={item.id} className="text-sm border-l-2 border-primary pl-3 py-1">
                <p className="text-zinc-800">{item.details || item.action}</p>
                <p className="text-xs text-zinc-500">{new Date(item.createdAt).toLocaleString()}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
