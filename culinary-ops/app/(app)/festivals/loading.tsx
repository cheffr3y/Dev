import { PageLoading } from "@/components/PageLoading";

// Roadmap 5.5: every page in this section is open to all signed-in roles, so no access redirect can follow this.
export default function Loading() {
  return <PageLoading />;
}
