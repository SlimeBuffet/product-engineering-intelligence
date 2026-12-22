import type { Metadata } from "next";
import { NotFoundState } from "../../src/components/not-found-state";

export const metadata: Metadata = {
  title: "Page not found",
  robots: {
    index: false,
    follow: false,
  },
};

export default function RouteNotFoundPage() {
  return <NotFoundState />;
}
