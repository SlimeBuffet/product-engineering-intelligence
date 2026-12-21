import { redirect } from "next/navigation";

export default function HomePage() {
  redirect("/workspaces/demo/projects/product-engineering");
}
