import {
  Form,
  formatFileSize,
  getPath,
  isFileRef,
  loadSubmissionDefinition,
  locateValues,
  migrateSubmission,
  renderMarkdown,
  type FieldErrors,
  type FileRef,
  type FormDef,
  type FormValues,
} from '@loom-forms/react';
import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { Link, useParams } from 'react-router';
import type { Ticket } from '../../shared/tickets';
import { reviewFormIdFor, TRIAGE_DEFINITION } from '../../shared/triage';
import { ApiError } from '../api';
import { useApi } from '../context';
import { ErrorSummary } from '../ErrorSummary';
import { formLayoutComponents } from '../formLayout';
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
    // The ticket's form may have a review form (`<form>-review`); staff fill in its latest version, else the fixed triage form.
    const [definition, review] = await Promise.all([
      loadSubmissionDefinition(store, ticket),
      store.load(reviewFormIdFor(ticket.formId), undefined, { signal }),
    ]);
    return { ticket, definition, review };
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
  return <TicketView initial={loaded.data.ticket} definition={loaded.data.definition} review={loaded.data.review} />;
}

function TicketView({ initial, definition, review }: { initial: Ticket; definition: FormDef | undefined; review: FormDef | undefined }) {
  const [ticket, setTicket] = useState(initial);
  const behind = ticket.latestVersion > ticket.definitionVersion;
  const { view, toggle, migrating, failure } = useMigratedView(ticket);
  // What the panel shows, and what **Copy as markdown** copies.
  const shown = view && behind ? view : definition && { definition, values: ticket.values };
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
      {behind && (
        <p className="notice">
          Submitted on version {ticket.definitionVersion}. The form is now version {ticket.latestVersion}.
        </p>
      )}
      <div className="panel">
        {behind && (
          <div className="view-toggle">
            <button type="button" aria-pressed={view !== undefined} onClick={toggle}>
              Show migrated to latest
            </button>
            <span role="status">{migrating ? 'Migrating…' : ''}</span>
            <p className="view-caption">
              {view
                ? `Answers migrated to version ${view.definition.version}, for display only. The ticket still holds its version ${ticket.definitionVersion} answers.`
                : `Answers as filed, against version ${ticket.definitionVersion}.`}
            </p>
          </div>
        )}
        {failure && (
          <p role="alert" className="notice notice-error">
            Couldn’t migrate this ticket to the latest version. {failure} The original answers are still shown.
          </p>
        )}
        {shown ? (
          <>
            <Form mode="display" definition={shown.definition} values={shown.values} emptyText="Not answered" components={formLayoutComponents} />
            {/* Keyed by the view, so “Copied” from one view isn’t claimed for the other. */}
            <CopyMarkdown key={view ? 'migrated' : 'original'} definition={shown.definition} values={shown.values} />
            <Attachments definition={shown.definition} values={shown.values} />
          </>
        ) : (
          <p className="notice">
            Version {ticket.definitionVersion} of this form is no longer stored, so its answers can’t be shown.
          </p>
        )}
      </div>
      <div className="panel">
        <TriageForm ticket={ticket} review={review} onSaved={setTicket} />
      </div>
      <p>
        <Link to="/tickets">Back to tickets</Link>
      </p>
    </>
  );
}

/** What `migrateSubmission` returns: the latest definition, and the ticket's values carried forward to it. */
interface MigratedView {
  definition: FormDef;
  values: FormValues;
}

/**
 * The **Show migrated to latest** toggle's state. The migration is display only:
 * `migrateSubmission` reads the stored versions and returns new values, and nothing
 * is written back. It runs on the first press and is kept for later ones. If it
 * fails (a gap in the version history, a version that is no longer stored), the
 * original view stays up and `failure` says why; pressing again tries again.
 */
function useMigratedView(ticket: Ticket) {
  const { store } = useApi();
  const [migrated, setMigrated] = useState<MigratedView>();
  const [showing, setShowing] = useState(false);
  const [migrating, setMigrating] = useState(false);
  const [failure, setFailure] = useState<string>();

  async function toggle() {
    if (migrating) return; // a second press while the first is still loading
    if (showing) return setShowing(false);
    setFailure(undefined);
    if (migrated) return setShowing(true);
    setMigrating(true);
    try {
      const result = await migrateSubmission(store, ticket);
      if (!result) throw new Error(`Version ${ticket.latestVersion} of this form is no longer stored.`);
      setMigrated(result);
      setShowing(true);
    } catch (error) {
      setFailure(asSentence(error instanceof Error ? error.message : String(error)));
    } finally {
      setMigrating(false);
    }
  }

  return { view: showing ? migrated : undefined, toggle, migrating, failure };
}

/** The file references among a ticket's answers, in form order, including inside repeating groups. */
function attachedFiles(definition: FormDef, values: FormValues): FileRef[] {
  const files: FileRef[] = [];
  for (const { field, path } of locateValues(definition, values)) {
    const value = field.type === 'file' ? getPath(values, path) : undefined;
    if (isFileRef(value)) files.push(value);
  }
  return files;
}

/**
 * Download links for the attached files. The server wants the role header, which a plain link can't send, so
 * a click fetches the file with it and saves the result under the stored name.
 */
function Attachments({ definition, values }: { definition: FormDef; values: FormValues }) {
  const { downloadFile } = useApi();
  const [failure, setFailure] = useState<string>();
  const files = attachedFiles(definition, values);
  if (files.length === 0) return null;

  async function download(event: MouseEvent<HTMLAnchorElement>, file: FileRef) {
    event.preventDefault();
    setFailure(undefined);
    try {
      const url = URL.createObjectURL(await downloadFile(file.id));
      const link = document.createElement('a');
      link.href = url;
      link.download = file.name;
      link.click();
      // The click starts the save synchronously; give it a moment before letting the data go.
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (error) {
      setFailure(`Couldn’t download ${file.name}. ${asSentence(error instanceof Error ? error.message : String(error))}`);
    }
  }

  return (
    <div className="attachments">
      <h3>Attachments</h3>
      <ul>
        {files.map((file) => (
          <li key={file.id}>
            <a href={`/api/files/${encodeURIComponent(file.id)}`} download={file.name} onClick={(event) => void download(event, file)}>
              {file.name}
            </a>{' '}
            <span className="muted">({formatFileSize(file.size)})</span>
          </li>
        ))}
      </ul>
      {failure && (
        <p role="alert" className="notice notice-error">
          {failure}
        </p>
      )}
    </div>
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

/**
 * The staff-only triage form, prefilled with what was saved: the ticket's form's review form if it has one, else
 * the fixed triage form. Its Status is what the list filters on. Saving checks against the latest review form version.
 */
function TriageForm({ ticket, review, onSaved }: { ticket: Ticket; review: FormDef | undefined; onSaved(ticket: Ticket): void }) {
  const definition = review ?? TRIAGE_DEFINITION;
  const noun = review ? 'Review' : 'Triage';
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
        setOutcome({ values, message: `Switch to Staff or Admin to save ${noun.toLowerCase()}, using the Role menu at the top.` });
      } else setOutcome({ values, message: asSentence(error instanceof Error ? error.message : String(error)) });
    }
  }

  return (
    <>
      {outcome && 'fieldErrors' in outcome && (
        <ErrorSummary definition={definition} values={outcome.values} errors={outcome.fieldErrors} />
      )}
      {outcome && 'message' in outcome && (
        <p ref={message} tabIndex={-1} role="alert" className="notice notice-error">
          {noun} wasn’t saved. {outcome.message} Your changes are still here.
        </p>
      )}
      {review && (
        <p className="muted">
          {ticket.reviewForm
            ? `Saved on ${review.title ?? review.id} version ${ticket.reviewForm.version}.`
            : `Not reviewed yet. This uses ${review.title ?? review.id} version ${review.version}.`}
          {ticket.reviewForm && review.version > ticket.reviewForm.version
            ? ` The review form is now version ${review.version}; saving uses it.`
            : ''}
        </p>
      )}
      {/* `initialValues` is read once; after a save the form already shows what was saved. */}
      <Form
        key={definition.id}
        definition={definition}
        initialValues={ticket.triage ?? undefined}
        onSubmit={submit}
        submitLabel={`Save ${noun.toLowerCase()}`}
        components={formLayoutComponents}
      />
      <p role="status">{outcome && 'saved' in outcome ? `${noun} saved.` : ''}</p>
    </>
  );
}
