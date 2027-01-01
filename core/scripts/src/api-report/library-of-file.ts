/** The npm package a declaration file belongs to, or undefined for repo files. */
export function libraryOfFile({ fileName }: { fileName: string }): string | undefined {
  const marker = "/node_modules/";
  const index = fileName.lastIndexOf(marker);
  if (index === -1) return undefined;
  const [first, second] = fileName.slice(index + marker.length).split("/");
  if (!first?.startsWith("@")) return first;
  if (first === "@types" && second) {
    const [scope, name] = second.split("__");
    return name ? `@${scope}/${name}` : scope;
  }
  return `${first}/${second}`;
}
