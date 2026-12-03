import { Form, loadSubmissionDefinition, renderMarkdown, type FieldErrors, type FormDef, type FormValues } from '@loom-forms/react';
import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import type { Ticket } from '../../shared/tickets';
import { TRIAGE_DEFINITION } from '../../shared/triage';
import { ApiError } from '../api';
import { useApi } from '../context';
import { ErrorSummary } from '../ErrorSummary';
import { DateTime, StatusBadge } from '../format';
import { clientRegistry } from '../registry';
import { RequireRole, SwitchRole } from '../role';
import { LoadStatus, NotFound } from '../Status';
import { useLoad } from '../useLoad';

/** `/tickets/:id` (staff): one ticket's answers, shown against the form version they were given for, and its triage. */
export function TicketDetail() {
  return (
    <RequireRole needed="staff" title="Ticket">
      <TicketPage />
    </RequireRole>
  );
}

function TicketPage() {
  const param = useParams().id ?? '';
  const { getTicket, store } = useApi();
  // Not keyed on the role: this page only renders for roles that may see it, and
  // refetching on Staff → Admin would throw away triage edits nobody saved.
  const loaded = useLoad(param, async (signal) => {
    if (!/^[1-9][0-9]*$/.test(param)) return undefined;
    const ticket = await getTicket(Number(param), signal);
    if (!ticket) return undefined;
    // The exact version the requester filled in, not the latest: an admin may have changed the form since.
    return { ticket, definition: await loadSubmissionDefinition(store, ticket) };
  });

  if (loaded.status === 'error' && loaded.error instanceof ApiError && loaded.error.status === 403) {
    return <SwitchRole title="Ticket" needed="staff" />;
  }
  if (loaded.status !== 'done') {
    return (
      <>
        <h1>Ticket #{param}</h1>
        <LoadStatus state={loaded} what="the ticket" />
      </>
    );
  }
  if (!loaded.data) return <NotFound what="ticket" />;
  return <TicketView initial={loaded.data.ticket} definition={loaded.data.definition} />;
}

function TicketView({ initial, definition }: { initial: Ticket; definition: FormDef | undefined }) {
  const [ticket, setTicket] = useState(initial);
  return (
    <>
      <h1>Ticket #{ticket.id}</h1>
      <dl className="meta">
        <div>
          <dt>Request type</dt>
          <dd>{definition?.title ?? ticket.formId}</dd>
        </div>
        <div>
          <dt>Form version</dt>
          <dd>v{ticket.definitionVersion}</dd>
        </div>
        <div>
          <dt>Submitted</dt>
          <dd>
            <DateTime iso={ticket.createdAt} />
          </dd>
        </div>
        <div>
          <dt>Status</dt>
          <dd>
            <StatusBadge status={ticket.status} />
          </dd>
        </div>
      </dl>
      <div className="panel">
        {definition ? (
          <>
            <Form mode="display" definition={definition} values={ticket.values} emptyText="Not answered" />
            <CopyMarkdown definition={definition} values={ticket.values} />
          </>
        ) : (
          <p className="notice">
            Version {ticket.definitionVersion} of this form is no longer stored, so its answers can’t be shown.
          </p>
        )}
      </div>
      <div className="panel">
        <TriageForm ticket={ticket} onSaved={setTicket} />
      </div>
      <p>
        <Link to="/tickets">Back to tickets</Link>
      </p>
    </>
  );
}

/** Puts the answers on the clipboard as markdown, ready to paste into an issue or a chat. */
function CopyMarkdown({ definition, values }: { definition: FormDef; values: FormValues }) {
  const [result, setResult] = useState<{ ok: true } | { ok: false; message: string }>();

  async function copy() {
    setResult(undefined); // so a second "Copied" is announced again
    try {
      // Same registry as the forms, so the severity answer reads "High", not "high".
      await navigator.clipboard.writeText(renderMarkdown(definition, values, clientRegistry, { title: true }));
      setResult({ ok: true });
    } catch (error) {
      // No clipboard outside a secure context (https or localhost), or permission refused.
      setResult({ ok: false, message: error instanceof Error ? error.message : String(error) });
    }
  }

  return (
    <div className="copy">
      <button type="button" onClick={copy}>
        Copy as markdown
      </button>
      <span role="status">{result?.ok ? 'Copied' : ''}</span>
      {result && !result.ok && (
        <p role="alert" className="notice notice-error">
          Couldn’t copy to the clipboard: {result.message}
        </p>
      )}
    </div>
  );
}

/** Server messages are short phrases ("No such ticket"); end one with a full stop so the next sentence reads apart. */
const asSentence = (message: string) => (/[.!?]$/.test(message.trim()) ? message.trim() : `${message.trim()}.`);

type Outcome =
  | { saved: true }
  | { values: FormValues; fieldErrors: FieldErrors }
  | { values: FormValues; message: string };

/** The fixed staff-only triage form, prefilled with the saved triage. Its Status is what the list filters on. */
function TriageForm({ ticket, onSaved }: { ticket: Ticket; onSaved(ticket: Ticket): void }) {
  const { saveTriage } = useApi();
  const [outcome, setOutcome] = useState<Outcome>();
  const message = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (outcome && 'message' in outcome) message.current?.focus();
  }, [outcome]);

  async function submit(values: FormValues) {
    setOutcome(undefined);
    try {
      onSaved(await saveTriage(ticket.id, values));
      setOutcome({ saved: true });
    } catch (error) {
      if (error instanceof ApiError && error.fieldErrors) setOutcome({ values, fieldErrors: error.fieldErrors });
      else if (error instanceof ApiError && error.status === 403) {
        setOutcome({ values, message: 'Switch to Staff or Admin to save triage, using the Role menu at the top.' });
      } else setOutcome({ values, message: asSentence(error instanceof Error ? error.message : String(error)) });
    }
  }

  return (
    <>
      {outcome && 'fieldErrors' in outcome && (
        <ErrorSummary definition={TRIAGE_DEFINITION} values={outcome.values} errors={outcome.fieldErrors} />
      )}
      {outcome && 'message' in outcome && (
        <p ref={message} tabIndex={-1} role="alert" className="notice notice-error">
          Triage wasn’t saved. {outcome.message} Your changes are still here.
        </p>
      )}
      {/* `initialValues` is read once; after a save the form already shows what was saved. */}
      <Form definition={TRIAGE_DEFINITION} initialValues={ticket.triage ?? undefined} onSubmit={submit} submitLabel="Save triage" />
      <p role="status">{outcome && 'saved' in outcome ? 'Triage saved.' : ''}</p>
    </>
  );
}
