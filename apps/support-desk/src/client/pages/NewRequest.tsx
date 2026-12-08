import { Link } from 'react-router';
import { isReviewFormId } from '../../shared/triage';
import { useApi } from '../context';
import { LoadStatus } from '../Status';
import { useLoad } from '../useLoad';

/** `/`: the request types a requester can choose from, one per stored form. */
export function NewRequest() {
  const { store } = useApi();
  const forms = useLoad('forms', async (signal) => {
    // `list()` gives IDs and titles; descriptions live in each definition, so load the latest of each.
    // Review forms (`<form>-review`) are staff's, not request types.
    const summaries = (await store.list({ signal })).filter((summary) => !isReviewFormId(summary.id));
    const definitions = await Promise.all(summaries.map((summary) => store.load(summary.id, undefined, { signal })));
    return definitions.filter((definition) => definition !== undefined);
  });

  return (
    <>
      <h1>New request</h1>
      <p>What do you need help with?</p>
      {forms.status !== 'done' ? (
        <LoadStatus state={forms} what="request types" />
      ) : forms.data.length === 0 ? (
        <p>There are no request types yet.</p>
      ) : (
        <ul className="card-list">
          {forms.data.map((definition) => (
            <li key={definition.id} className="card">
              <h2>
                <Link to={`/new/${encodeURIComponent(definition.id)}`}>{definition.title ?? definition.id}</Link>
              </h2>
              {definition.description && <p>{definition.description}</p>}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
