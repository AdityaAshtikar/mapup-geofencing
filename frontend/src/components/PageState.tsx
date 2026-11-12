interface PageStateProps {
  title: string;
  message?: string;
}

export function LoadingState({ title, message = "Loading your workspace…" }: PageStateProps) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600 shadow-sm" role="status">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
      <span>
        <span className="font-semibold text-slate-800">{title}</span>
        <span className="ml-2">{message}</span>
      </span>
    </div>
  );
}

interface ErrorStateProps extends PageStateProps {
  onRetry?: () => void;
}

export function ErrorState({ title, message = "Something went wrong.", onRetry }: ErrorStateProps) {
  return (
    <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5" role="alert">
      <h2 className="text-sm font-semibold text-rose-900">{title}</h2>
      <p className="mt-1 text-sm text-rose-800">{message}</p>
      {onRetry && (
        <button
          className="mt-3 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-sm font-semibold text-rose-800 transition hover:bg-rose-100"
          onClick={onRetry}
          type="button"
        >
          Try again
        </button>
      )}
    </div>
  );
}
