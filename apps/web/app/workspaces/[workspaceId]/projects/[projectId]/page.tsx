import { notFound } from "next/navigation";
import { WorkspaceShell } from "../../../../../src/components/workspace-shell";
import {
  DEMO_PROJECTS,
  DEMO_WORKSPACE,
  findDemoProject,
} from "../../../../../src/lib/workspace-data";

export const dynamicParams = false;

export function generateStaticParams() {
  return DEMO_PROJECTS.map((project) => ({
    workspaceId: DEMO_WORKSPACE.slug,
    projectId: project.slug,
  }));
}

type ProjectPageProps = {
  params: Promise<{
    workspaceId: string;
    projectId: string;
  }>;
};

export default async function ProjectPage({ params }: ProjectPageProps) {
  const { workspaceId, projectId } = await params;

  if (workspaceId !== DEMO_WORKSPACE.slug) {
    notFound();
  }

  const project = findDemoProject(projectId);
  if (!project) {
    notFound();
  }

  return <WorkspaceShell project={project} workspace={DEMO_WORKSPACE} />;
}
