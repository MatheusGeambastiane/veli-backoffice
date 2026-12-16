import { ClassDetailsPage } from "@/features/classes/pages/ClassDetailsPage";

type PageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ matricula?: string }>;
};

export default async function Page({ params, searchParams }: PageProps) {
  const { id } = await params;
  const { matricula } = await searchParams;
  return <ClassDetailsPage classId={id} initialSubscriptionId={matricula} />;
}
