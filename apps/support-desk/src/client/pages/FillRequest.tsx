import { Form, type FieldErrors, type FormDef, type FormValues } from '@loom-forms/react';
import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import type { Ticket } from '../../shared/tickets';
import { ApiError } from '../api';
import { useApi } from '../context';
import { ErrorSummary } from '../ErrorSummary';
import { formLayoutComponents } from '../formLayout';
import { LoadStatus, NotFound } from '../Status';
import { useLoad } from '../useLoad';
import { WizardReview } from '../WizardReview';

/** `/new/:formId`: fill in the latest version of a request form and file it as a ticket. */
export function FillRequest() {
  const formId = useParams().formId ?? '';
  const { store } = useApi();
  const form = useLoad(formId, (signal) => store.load(formId, undefined, { signal }));

  if (form.status !== 'done') return <LoadStatus state={form} what="the form" />;
  if (!form.data) return <NotFound what="request type" />;
  // `key` gives each form version its own state.
  return <RequestForm key={`${form.data.id}@${form.data.version}`} definition={form.data} />;
}

type Submission =
  | { values: FormValues; fieldErrors: FieldErrors }
  | { values: FormValues; message: string; canRetry: boolean };

/** Network failures and 5xx can succeed on a second try; other refusals (400, 404, 413) won't. */
const isRetryable = (error: unknown) =>
  error instanceof ApiError && (error.status === undefined || error.status >= 500);

function RequestForm({ definition }: { definition: FormDef }) {
  const { createTicket } = useApi();
  const [ticket, setTicket] = useState<Ticket>();
  const [failure, setFailure] = useState<Submission>();
  const formArea = useRef<HTMLDivElement>(null);
  const notice = useRef<HTMLDivElement>(null);
  // Retry unmounts itself (a new attempt clears the failure), so move focus to
  // each new failure message rather than leaving it on <body>.
  useEffect(() => {
    if (failure && 'message' in failure) notice.current?.focus();
  }, [failure]);

  async function submit(values: FormValues) {
    setFailure(undefined);
    try {
      // Record which version was filled in: the server validates against exactly that one.
      setTicket(await createTicket({ formId: definition.id, definitionVersion: definition.version, values }));
    } catch (error) {
      // `<Form>` keeps what was typed; we only report why the server said no.
      if (error instanceof ApiError && error.fieldErrors) setFailure({ values, fieldErrors: error.fieldErrors });
      else
        setFailure({ values, message: error instanceof Error ? error.message : String(error), canRetry: isRetryable(error) });
    }
  }

  if (ticket) return <Confirmation definition={definition} ticket={ticket} />;

  return (
    <>
      <h1>New request</h1>
      {/* The form shows its own title (as an <h2>) and description. */}
      {failure && 'fieldErrors' in failure && (
        <ErrorSummary definition={definition} values={failure.values} errors={failure.fieldErrors} />
      )}
      {failure && 'message' in failure && (
        <div ref={notice} tabIndex={-1} role="alert" className="notice notice-error">
          <p>
            {failure.message}
            {failure.canRetry && ' Your answers are still here.'}
          </p>
          {failure.canRetry && (
            // Submits the form as it is now, so its own validation runs again first.
            <button type="button" onClick={() => formArea.current?.querySelector('form')?.requestSubmit()}>
              Retry
            </button>
          )}
        </div>
      )}
      <div ref={formArea}>
        <Form
          definition={definition}
          onSubmit={submit}
          submitLabel="Submit request"
          components={formLayoutComponents}
          // A wizard ends on a review of the answers, with an Edit button per step.
          review={definition.layout === 'wizard' ? (context) => <WizardReview definition={definition} context={context} /> : undefined}
        />
      </div>
    </>
  );
}

/** Shown after filing: the stored answers, rendered read-only from the same definition. */
function Confirmation({ definition, ticket }: { definition: FormDef; ticket: Ticket }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  return (
    <>
      <h1 ref={heading} tabIndex={-1}>
        Ticket #{ticket.id} submitted
      </h1>
      <p>Thanks. Our support team will pick it up soon. This is what we received:</p>
      <div className="panel">
        <Form mode="display" definition={definition} values={ticket.values} emptyText="Not answered" components={formLayoutComponents} />
      </div>
      <p>
        <Link to="/">File another request</Link>
      </p>
    </>
  );
}
