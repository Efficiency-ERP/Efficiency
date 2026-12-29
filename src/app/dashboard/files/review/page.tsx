import { redirect } from "next/navigation"
import { ReviewScreen } from "@/components/review-screen"

export default async function ReviewPage({ searchParams }: { searchParams: Promise<{ file?: string }> }) {
  const { file } = await searchParams
  if (!file) redirect("/dashboard/files")
  return <ReviewScreen key={file} fileId={file} />
}
