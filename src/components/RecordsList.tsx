import type { WildlifeRecord } from "../lib/gbif";
import {
  datasetUrl,
  describeBasis,
  describeLicence,
  formatCoordinates,
  formatEventDate,
  formatUncertainty,
  occurrenceUrl,
} from "../lib/format";

interface Props {
  records: WildlifeRecord[];
  onShowOnMap: (key: number) => void;
}

export function RecordsList({ records, onShowOnMap }: Props) {
  return (
    <ol className="records" aria-label="Records">
      {records.map((record, index) => {
        const date = formatEventDate(record.eventDate);
        const licence = describeLicence(record.license);
        const uncertainty = formatUncertainty(record.uncertaintyMetres);
        const place = [record.locality, record.region].filter(Boolean).join(", ");
        const headingId = `record-${record.key}`;
        return (
          <li key={record.key}>
            <article className="record" aria-labelledby={headingId}>
              <h3 id={headingId}>
                <span className="sr-only">Record {index + 1}: </span>
                {date ?? "Date not recorded"}
              </h3>
              <dl>
                <div>
                  <dt>Dataset</dt>
                  <dd>
                    {record.datasetKey ? (
                      <a href={datasetUrl(record.datasetKey)} target="_blank" rel="noopener noreferrer">
                        {record.datasetName ?? "Unnamed dataset"}
                      </a>
                    ) : (
                      (record.datasetName ?? "Not stated")
                    )}
                  </dd>
                </div>
                <div>
                  <dt>Type of record</dt>
                  <dd>{describeBasis(record.basisOfRecord)}</dd>
                </div>
                <div>
                  <dt>Licence</dt>
                  <dd>
                    {licence.url ? (
                      <a href={licence.url} target="_blank" rel="noopener noreferrer">
                        {licence.label}
                      </a>
                    ) : (
                      licence.label
                    )}
                  </dd>
                </div>
                <div>
                  <dt>Where</dt>
                  <dd>
                    {place && <>{place}<br /></>}
                    {formatCoordinates(record.latitude, record.longitude)}
                    {uncertainty && <> ({uncertainty})</>}
                  </dd>
                </div>
                {record.recordedBy && (
                  <div>
                    <dt>Recorded by</dt>
                    <dd>{record.recordedBy}</dd>
                  </div>
                )}
              </dl>
              <div className="record-actions">
                <a href={occurrenceUrl(record.key)} target="_blank" rel="noopener noreferrer">
                  View record on GBIF<span className="sr-only"> ({date ?? "date not recorded"}, opens in a new tab)</span>
                </a>
                <button type="button" className="secondary" onClick={() => onShowOnMap(record.key)}>
                  Show on map<span className="sr-only"> ({date ?? "date not recorded"})</span>
                </button>
              </div>
            </article>
          </li>
        );
      })}
    </ol>
  );
}
