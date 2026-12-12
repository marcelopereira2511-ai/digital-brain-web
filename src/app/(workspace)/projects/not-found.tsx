import Link from "next/link";
export default function NotFound() { return <div className="empty-state"><h1>Project not found.</h1><p>This project is unavailable or you do not have access.</p><Link className="secondary" href="/projects">Back to projects</Link></div>; }
