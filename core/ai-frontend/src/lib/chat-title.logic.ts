/** The name a chat is shown under; a chat gets its own after the first answer. */
export function chatTitle({ title }: { title: string | null | undefined }): string {
  return title?.trim() || "Untitled chat";
}
