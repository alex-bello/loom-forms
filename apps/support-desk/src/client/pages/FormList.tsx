import { Link } from 'react-router';
import type { FormSummary } from '@loom-forms/react';
import { isReviewFormId } from '../../shared/triage';
import { useApi } from '../context';
import { DateTime } from '../format';
import { RequireRole } from '../role';
import { LoadStatus } from '../Status';
import { useLoad } from '../useLoad';

/** `/admin/forms` (admin): every stored request form, from `store.list()`, with a way to add one. */
export function FormList() {
  return (
    <RequireRole needed="admin" title="Forms">
      <Forms />
    </RequireRole>
  );
}

function Forms() {
  const { store } = useApi();
  // `list()` is one summary per form: its ID, title, latest version and when that was saved.
  const forms = useLoad('forms', (signal) => store.list({ signal }));

  return (
    <>
      <h1>Forms</h1>
      <p>
        Each form is a request type. Saving an edit adds a new version; tickets already filed keep showing the version they were filed
        with.
      </p>
      <p>
        <Link className="button-link" to="/admin/forms/new">
          New form
        </Link>
      </p>
      {forms.status !== 'done' ? (
        <LoadStatus state={forms} what="forms" />
      ) : forms.data.length === 0 ? (
        <p>There are no forms yet.</p>
      ) : (
        <>
          <FormTable caption="Forms" forms={forms.data.filter((form) => !isReviewFormId(form.id))} />
          {forms.data.some((form) => isReviewFormId(form.id)) && (
            <>
              <h2>Review forms</h2>
              <p>
                A form <code>X</code> may have a review form with the ID <code>X-review</code>. Staff fill it in on a ticket instead of the
                fixed triage form. It needs a Status select with the values open, in-progress and closed, because the ticket list filters on it.
              </p>
              <FormTable caption="Review forms" forms={forms.data.filter((form) => isReviewFormId(form.id))} />
            </>
          )}
        </>
      )}
    </>
  );
}

function FormTable({ caption, forms }: { caption: string; forms: readonly FormSummary[] }) {
  return (
    <table className="tickets">
      <caption className="visually-hidden">{caption}</caption>
      <thead>
        <tr>
          <th scope="col">Title</th>
          <th scope="col">ID</th>
          <th scope="col">Latest version</th>
          <th scope="col">Last updated</th>
        </tr>
      </thead>
      <tbody>
        {forms.map((form) => (
          <tr key={form.id}>
            <th scope="row">
              <Link to={`/admin/forms/${encodeURIComponent(form.id)}`}>{form.title ?? form.id}</Link>
            </th>
            <td>
              <code>{form.id}</code>
            </td>
            <td>v{form.latestVersion}</td>
            <td>
              <DateTime iso={form.updatedAt} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
