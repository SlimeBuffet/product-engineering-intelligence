import { NextResponse, type NextRequest } from "next/server";
import { DEMO_PROJECTS, DEMO_WORKSPACE } from "./src/lib/workspace-data";

const PROJECT_ROUTE =
  /^\/workspaces\/([^/]+)\/projects\/([^/]+)\/?$/;

export function proxy(request: NextRequest) {
  const match = PROJECT_ROUTE.exec(request.nextUrl.pathname);
  if (!match) {
    return NextResponse.next();
  }

  const [, workspaceId, projectId] = match;
  const projectExists = DEMO_PROJECTS.some(
    (project) => project.slug === projectId,
  );

  if (workspaceId === DEMO_WORKSPACE.slug && projectExists) {
    return NextResponse.next();
  }

  const destination = request.nextUrl.clone();
  destination.pathname = "/route-not-found";
  destination.search = "";

  return NextResponse.rewrite(destination, { status: 404 });
}

export const config = {
  matcher: ["/workspaces/:workspaceId/projects/:projectId"],
};
