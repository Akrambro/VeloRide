import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, FileText, ShieldCheck } from 'lucide-react';

interface OperationsDriverApplication {
  application_id: string;
  applicant_id: string;
  applicant_name: string;
  applicant_phone: string | null;
  city_name: string;
  vehicle_type: 'bike' | 'auto' | 'cab';
  vehicle_model: string;
  registration_number: string;
  license_document_path: string;
  vehicle_document_path: string;
  permit_document_path: string | null;
  created_at: string;
}

type DocumentKind = 'license' | 'vehicle' | 'permit';

interface OperationsViewProps {
  apiFetch: <T = unknown>(url: string, options?: RequestInit) => Promise<T>;
}

const DOCUMENT_LABELS: Record<DocumentKind, string> = {
  license: 'Driving licence',
  vehicle: 'Vehicle registration',
  permit: 'Commercial permit',
};

export function OperationsView({ apiFetch }: OperationsViewProps) {
  const [applications, setApplications] = useState<OperationsDriverApplication[]>([]);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [documentLinks, setDocumentLinks] = useState<
    Record<string, { url: string; label: string }>
  >({});
  const [loading, setLoading] = useState(true);
  const [busyApplicationId, setBusyApplicationId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const refreshApplications = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await apiFetch<{ applications: OperationsDriverApplication[] }>(
        '/api/ops/driver-applications'
      );
      setApplications(response.applications);
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Unable to load driver applications.'
      );
    } finally {
      setLoading(false);
    }
  }, [apiFetch]);

  useEffect(() => {
    void refreshApplications();
  }, [refreshApplications]);

  const review = async (
    applicationId: string,
    decision: 'approved' | 'rejected'
  ) => {
    const reviewNote = reviewNotes[applicationId]?.trim() ?? '';
    if (decision === 'rejected' && !reviewNote) {
      setError('Add a review note before rejecting an application.');
      return;
    }

    setBusyApplicationId(applicationId);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/ops/driver-applications/${applicationId}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision, reviewNote }),
      });
      setApplications((current) =>
        current.filter((application) => application.application_id !== applicationId)
      );
      setNotice(
        decision === 'approved'
          ? 'Application approved. Driver access is now active.'
          : 'Application rejected. The review note was saved.'
      );
    } catch (requestError) {
      setError(
        requestError instanceof Error ? requestError.message : 'Unable to review application.'
      );
    } finally {
      setBusyApplicationId(null);
    }
  };

  const requestDocumentLink = async (
    application: OperationsDriverApplication,
    kind: DocumentKind
  ) => {
    const key = `${application.application_id}:${kind}`;
    setError(null);
    try {
      const response = await apiFetch<{ url: string }>(
        `/api/ops/driver-applications/${application.application_id}/documents/${kind}`
      );
      setDocumentLinks((current) => ({
        ...current,
        [key]: { url: response.url, label: DOCUMENT_LABELS[kind] },
      }));
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : 'Unable to create a secure document link.'
      );
    }
  };

  return (
    <section className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-blue-600" />
            <h1 className="text-xl font-bold text-slate-900">Driver application review</h1>
          </div>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">
            Review identity and vehicle documents before granting driver access. Approval creates
            an offline driver profile; it does not put the driver online.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refreshApplications()}
          disabled={loading}
          className="min-h-[40px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          Refresh queue
        </button>
      </header>

      {error && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          {notice}
        </p>
      )}
      {loading ? (
        <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-500">
          Loading applications...
        </p>
      ) : applications.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
          No pending driver applications.
        </p>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {applications.map((application) => (
            <article
              key={application.application_id}
              className="space-y-4 rounded-xl border border-slate-200 bg-white p-5"
            >
              <div className="flex flex-wrap justify-between gap-2">
                <div>
                  <h2 className="font-semibold text-slate-900">{application.applicant_name}</h2>
                  <p className="text-xs text-slate-500">
                    {application.applicant_phone || 'No phone on profile'} · {application.city_name}
                  </p>
                </div>
                <span className="h-fit rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-semibold capitalize text-amber-800">
                  {application.vehicle_type}
                </span>
              </div>

              <dl className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <dt className="text-slate-500">Vehicle</dt>
                  <dd className="mt-0.5 font-medium text-slate-900">{application.vehicle_model}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Registration</dt>
                  <dd className="mt-0.5 font-mono font-medium text-slate-900">
                    {application.registration_number}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-slate-500">Submitted</dt>
                  <dd className="mt-0.5 text-slate-800">
                    {new Date(application.created_at).toLocaleString()}
                  </dd>
                </div>
              </dl>

              <div className="flex flex-wrap gap-2">
                {(['license', 'vehicle', 'permit'] as const).map((kind) => {
                  if (kind === 'permit' && !application.permit_document_path) return null;
                  const key = `${application.application_id}:${kind}`;
                  const link = documentLinks[key];
                  return (
                    <div key={kind} className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void requestDocumentLink(application, kind)}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        {DOCUMENT_LABELS[kind]}
                      </button>
                      {link && (
                        <a
                          href={link.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 underline"
                        >
                          Open <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  );
                })}
              </div>

              <div>
                <label
                  htmlFor={`review-note-${application.application_id}`}
                  className="mb-1 block text-xs font-medium text-slate-600"
                >
                  Review note (required to reject)
                </label>
                <textarea
                  id={`review-note-${application.application_id}`}
                  maxLength={1000}
                  rows={2}
                  value={reviewNotes[application.application_id] ?? ''}
                  onChange={(event) =>
                    setReviewNotes((current) => ({
                      ...current,
                      [application.application_id]: event.target.value,
                    }))
                  }
                  className="w-full resize-y rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busyApplicationId === application.application_id}
                  onClick={() => void review(application.application_id, 'approved')}
                  className="min-h-[40px] flex-1 rounded-lg bg-emerald-700 px-3 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  {busyApplicationId === application.application_id ? 'Saving...' : 'Approve'}
                </button>
                <button
                  type="button"
                  disabled={busyApplicationId === application.application_id}
                  onClick={() => void review(application.application_id, 'rejected')}
                  className="min-h-[40px] flex-1 rounded-lg border border-red-200 bg-white px-3 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                >
                  Reject
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
