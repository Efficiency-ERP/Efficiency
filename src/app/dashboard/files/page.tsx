import { UnfiledFiles } from "@/components/reading-unfiled"

export default async function UnfiledFilesPage({ searchParams }: { searchParams: Promise<{ open?: string }> }) {
  const { open } = await searchParams
  return <UnfiledFiles open={open} />
}
