"use client";
export default function PlaybooksError({ reset }: { reset: () => void }) { return <div className="empty-state"><h1>Unable to load playbooks.</h1><p className="muted">Please check your connection and try again.</p><button className="secondary" onClick={reset}>Try again</button></div>; }
