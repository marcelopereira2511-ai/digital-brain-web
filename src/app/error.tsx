"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return <main className="session-shell"><section className="session-card"><h1>Something went wrong.</h1><p>Please try again in a moment.</p><button className="primary" onClick={reset}>Try again</button></section></main>;
}
