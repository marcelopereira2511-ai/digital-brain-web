"use client";
import { useActionState, useState } from "react";
import Link from "next/link";
import { createProject } from "./actions";
export function CreateForm() {
  const [state, action, pending] = useActionState(createProject, {});
  const [title, setTitle] = useState("");
  const [project, setProject] = useState("");
  return <form action={action} className="project-form" noValidate>
    <fieldset disabled={pending}>
      <label htmlFor="title">Title</label>
      <input id="title" name="title" value={title} onChange={e => setTitle(e.target.value)} required placeholder="What are you working on?" aria-describedby={state.error ? "create-error" : undefined}/>
      <label htmlFor="project">Milestone note <span className="muted">(optional)</span></label>
      <input id="project" name="project" value={project} onChange={e => setProject(e.target.value)} placeholder="Which milestone or step is this project at?"/>
      <p className="muted">New projects start as active. You can add a summary after creating one.</p>
      <p role="alert" id="create-error" className="form-error">{state.error}</p>
      <div className="form-buttons"><Link className="secondary" href="/projects">Cancel</Link><button className="primary" type="submit">{pending ? "Creating…" : "Create project"}</button></div>
    </fieldset>
  </form>;
}
