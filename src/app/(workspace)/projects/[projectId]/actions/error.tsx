"use client";
export default function ErrorPage({reset}:{reset:()=>void}){return <section className="empty-state"><h2>Unable to load actions.</h2><p>Please try again.</p><button className="secondary" onClick={reset}>Try again</button></section>;}
