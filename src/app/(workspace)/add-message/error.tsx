"use client";
export default function ErrorPage({reset}:{reset:()=>void}){return <div className="empty-state"><h2>Unable to load projects.</h2><p>Please try again in a moment.</p><button className="secondary" onClick={reset}>Try again</button></div>;}
