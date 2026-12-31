/**
 * Where one person's joining documents are stored. Documents uploaded before the folder was named
 * after the record are in one named after the start of their private link.
 */
export function joiningFolders(joining: { id: string; candidateToken: string }): string[] {
  return [`joining/${joining.id}/`, `joining/${joining.candidateToken.slice(0, 32)}/`];
}
