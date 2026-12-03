import { Link, useSearchParams } from 'react-router';
import { isTicketStatus, statusLabel, TICKET_STATUSES } from '../../shared/triage';
import { ApiError } from '../api';
import { useApi } from '../context';
import { DateTime, StatusBadge } from '../format';
import { RequireRole, SwitchRole, useRole } from '../role';
import { LoadStatus } from '../Status';
import { useLoad } from '../useLoad';

const FILTERS = [{ value: undefined, label: 'All' }, ...TICKET_STATUSES];

/** `/tickets` (staff): every ticket, filtered by status. The filter is in the URL, so it survives a reload. */
export function TicketList() {
  return (
    <RequireRole needed="staff" title="Tickets">
      <Tickets />
    </RequireRole>
  );
}

function Tickets() {
  const { listTickets } = useApi();
  const [role] = useRole();
  const [params] = useSearchParams();
  const requested = params.get('status');
  const status = isTicketStatus(requested) ? requested : undefined;
  const tickets = useLoad(`${role}:${status ?? 'all'}`, (signal) => listTickets(status, signal));

  // The server has the last word on roles: if it says no, say what the client would have.
  if (tickets.status === 'error' && tickets.error instanceof ApiError && tickets.error.status === 403) {
    return <SwitchRole title="Tickets" needed="staff" />;
  }

  return (
    <>
      <h1>Tickets</h1>
      <nav aria-label="Filter by status" className="filters">
        <ul>
          {FILTERS.map((filter) => (
            <li key={filter.label}>
              <Link
                to={filter.value ? `/tickets?status=${filter.value}` : '/tickets'}
                aria-current={filter.value === status ? 'page' : undefined}
              >
                {filter.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {tickets.status !== 'done' ? (
        <LoadStatus state={tickets} what="tickets" />
      ) : tickets.data.length === 0 ? (
        <p>{status ? `No tickets are ${statusLabel(status).toLowerCase()}.` : 'No tickets yet.'}</p>
      ) : (
        <table className="tickets">
          <caption className="visually-hidden">
            {status ? `${statusLabel(status)} tickets` : 'All tickets'}, newest first
          </caption>
          <thead>
            <tr>
              <th scope="col">Ticket</th>
              <th scope="col">Request type</th>
              <th scope="col">Form version</th>
              <th scope="col">Submitted</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {tickets.data.map((ticket) => (
              <tr key={ticket.id}>
                <th scope="row">
                  <Link to={`/tickets/${ticket.id}`}>#{ticket.id}</Link>
                </th>
                <td>{ticket.formTitle}</td>
                <td>
                  {/* An older version is marked, so staff can tell at a glance which tickets predate the current form. */}
                  {ticket.latestVersion > ticket.definitionVersion
                    ? `v${ticket.definitionVersion} of ${ticket.latestVersion}`
                    : `v${ticket.definitionVersion}`}
                </td>
                <td>
                  <DateTime iso={ticket.createdAt} />
                </td>
                <td>
                  <StatusBadge status={ticket.status} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
