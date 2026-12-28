import { useEffect, useState } from 'react';
import { ChevronDown, Download, Search } from 'lucide-react';

const source = '/THIRD_PARTY_NOTICES.txt';

export default function LicenseList() {
  const [entries, setEntries] = useState<string[]>();
  const [query, setQuery] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    fetch(source, { signal: controller.signal })
      .then((response) => (response.ok ? response.text() : ''))
      .then((text) =>
        setEntries(
          text
            .split(/\r?\n={64}\r?\n/)
            .slice(1)
            .map((item) => item.trim()),
        ),
      )
      .catch(() => {
        if (!controller.signal.aborted) setEntries([]);
      });
    return () => controller.abort();
  }, []);
  const results = entries?.filter((item) =>
    item.split('\n')[0].toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <div className="license-list">
      <div className="license-tools">
        <label>
          <Search size={17} />
          <input
            type="search"
            aria-label="Search licenses"
            placeholder="Search libraries and licenses"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <a href={source} download>
          <Download size={16} />
          Download all notices
        </a>
      </div>
      <p role="status">
        {!entries
          ? 'Loading notices…'
          : !entries.length
            ? 'Unable to load notices. Try the download above.'
            : !results?.length
              ? 'No matching notices'
              : results.length + (results.length === 1 ? ' notice' : ' notices')}
      </p>
      {results?.map((item) => {
        const [title, ...body] = item.split('\n');
        const parts = /^(.+) ([\d.]+) \((.+)\)$/.exec(title);
        return (
          <details key={title}>
            <summary>
              <span>
                {parts ? parts[1] : title}
                {parts && <small>v{parts[2]}</small>}
              </span>
              {parts && <em>{parts[3]}</em>}
              <ChevronDown size={17} />
            </summary>
            <p>{body.join('\n').trim()}</p>
          </details>
        );
      })}
    </div>
  );
}
