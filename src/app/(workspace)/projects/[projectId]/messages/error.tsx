"use client";
export default function MessageError({reset}:{reset:()=>void}) {return <div className="empty-state"><h2>Unable to load messages.</h2><p className="muted">Please try again in a moment.</p><button className="secondary" onClick={reset}>Try again</button></div>;}
