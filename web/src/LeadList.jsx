import { useEffect, useState } from 'react';
import { api, formatIST } from './api.js';

const PAGE_SIZE = 50;

export default function LeadList({ onOpen }) {
  const [leads, setLeads] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api(`/leads?limit=${PAGE_SIZE}&offset=0`)
      .then((page) => {
        setLeads(page);
        setHasMore(page.length === PAGE_SIZE);
      })
      .catch((e) => setError(e.message));
  }, []);

  async function loadMore() {
    setLoadingMore(true);
    try {
      const page = await api(`/leads?limit=${PAGE_SIZE}&offset=${leads.length}`);
      setLeads((current) => [...current, ...page]);
      setHasMore(page.length === PAGE_SIZE);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoadingMore(false);
    }
  }

  if (error) return <p className="error">{error}</p>;
  if (!leads) return <p>Loading leads...</p>;

  return (
    <section>
      <h1>Leads</h1>
      <table>
        <thead>
          <tr>
            <th>Name</th>
            <th>Team</th>
            <th>Owner</th>
            <th>Notes</th>
            <th>Received</th>
          </tr>
        </thead>
        <tbody>
          {leads.map((lead) => (
            <tr key={lead.id} onClick={() => onOpen(lead.id)}>
              <td>{lead.name}</td>
              <td>{lead.team}</td>
              <td>{lead.owner_name ?? 'Unassigned'}</td>
              <td>{lead.notes_count}</td>
              <td>{formatIST(lead.created_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {hasMore && (
        <button type="button" disabled={loadingMore} onClick={loadMore}>
          {loadingMore ? 'Loading...' : 'Load more leads'}
        </button>
      )}
    </section>
  );
}
