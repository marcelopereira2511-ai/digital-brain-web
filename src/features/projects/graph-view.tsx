"use client";
import { useMemo } from "react";
import { useRouter } from "next/navigation";

export type GraphProject = { id: string; title: string; status: string };

const STATUS_COLOR: Record<string, string> = {
  active: "#6c9376",
  paused: "#735b19",
  closed: "#59605a",
  archived: "#554666",
};

const WIDTH = 900;
const HEIGHT = 560;
const RADIUS = 9;
const MIN_GAP = 6;
const RELAXATION_PASSES = 200;

// Deterministic per-project seed (FNV-1a) feeding a small PRNG (mulberry32), so a given
// project always lands at the same starting point across reloads instead of jumping
// around -- an organic scatter, not a stable-but-arbitrary one.
function hashSeed(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) { h ^= id.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function mulberry32(seed: number) {
  let a = seed;
  return function random() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

type Node = GraphProject & { x: number; y: number };

// Random starting positions, then a fixed number of repulsion passes so overlapping
// nodes push apart -- an organic point cloud, never a grid and never edges between nodes.
function layoutNodes(projects: GraphProject[]): Node[] {
  const nodes: Node[] = projects.map(p => {
    const random = mulberry32(hashSeed(p.id));
    return { ...p, x: RADIUS + random() * (WIDTH - 2 * RADIUS), y: RADIUS + random() * (HEIGHT - 2 * RADIUS) };
  });
  const minDist = RADIUS * 2 + MIN_GAP;
  for (let pass = 0; pass < RELAXATION_PASSES; pass++) {
    let moved = false;
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i], b = nodes[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 0.001;
        if (dist >= minDist) continue;
        moved = true;
        const push = (minDist - dist) / 2;
        const ux = dx / dist, uy = dy / dist;
        a.x = clamp(a.x - ux * push, RADIUS, WIDTH - RADIUS);
        a.y = clamp(a.y - uy * push, RADIUS, HEIGHT - RADIUS);
        b.x = clamp(b.x + ux * push, RADIUS, WIDTH - RADIUS);
        b.y = clamp(b.y + uy * push, RADIUS, HEIGHT - RADIUS);
      }
    }
    if (!moved) break;
  }
  return nodes;
}

export function ProjectsGraphView({ projects }: { projects: GraphProject[] }) {
  const router = useRouter();
  const nodes = useMemo(() => layoutNodes(projects), [projects]);

  if (!nodes.length) return <div className="empty-state"><h2>No projects to show.</h2><p className="muted">Projects with this status will appear here.</p></div>;

  function open(id: string) { router.push("/projects/" + id); }

  return <svg className="projects-graph" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label="Projects graph: one node per project, colored by status, positioned freely with no connecting lines">
    {nodes.map(node => <g key={node.id} className="graph-node" role="link" tabIndex={0} aria-label={node.title + " (" + node.status + ")"}
      onClick={() => open(node.id)}
      onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(node.id); } }}>
      <title>{node.title}</title>
      <circle cx={node.x} cy={node.y} r={RADIUS} fill={STATUS_COLOR[node.status] ?? STATUS_COLOR.active} />
    </g>)}
  </svg>;
}
