import { useEffect, useState } from "react";

// Only local selections own a blob URL. Never revoke URLs supplied by the API.
export function useFilePreview() {
  const [selection, setSelection] = useState<{ file: File; url: string } | null>(null);

  function selectFile(file: File | null) {
    setSelection(file ? { file, url: URL.createObjectURL(file) } : null);
  }

  useEffect(() => {
    if (selection) return () => URL.revokeObjectURL(selection.url);
  }, [selection]);

  return [selection?.file ?? null, selectFile, selection?.url ?? null] as const;
}
