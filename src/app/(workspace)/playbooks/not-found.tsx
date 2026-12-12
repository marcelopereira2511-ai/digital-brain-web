import Link from "next/link";
export default function NotFound() { return <div className="empty-state"><h1>Playbook not found.</h1><p>This playbook is unavailable or you do not have access.</p><Link className="secondary" href="/playbooks">Back to playbooks</Link></div>; }
