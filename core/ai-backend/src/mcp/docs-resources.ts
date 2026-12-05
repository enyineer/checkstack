import type { DocsIndexEntry } from "../generated/docs-index";

/** URI scheme for docs pages exposed as MCP resources. */
export const DOCS_RESOURCE_SCHEME = "checkstack-docs://";

/** The page that sits at the docs root has an empty slug. */
const ROOT_PAGE_NAME = "index";

export interface McpResourceDescriptor {
  uri: string;
  name: string;
  title: string;
  description?: string;
  mimeType: "text/markdown";
}

export function docsResourceUri({ slug }: { slug: string }): string {
  return `${DOCS_RESOURCE_SCHEME}${slug === "" ? ROOT_PAGE_NAME : slug}`;
}

export function describeDocsResource({
  entry,
}: {
  entry: DocsIndexEntry;
}): McpResourceDescriptor {
  return {
    uri: docsResourceUri({ slug: entry.slug }),
    name: entry.slug === "" ? ROOT_PAGE_NAME : entry.slug,
    title: entry.title,
    ...(entry.description ? { description: entry.description } : {}),
    mimeType: "text/markdown",
  };
}

/** Find the docs page a `checkstack-docs://<slug>` URI addresses. */
export function findDocsEntry({
  docs,
  uri,
}: {
  docs: readonly DocsIndexEntry[];
  uri: string;
}): DocsIndexEntry | undefined {
  return docs.find((entry) => docsResourceUri({ slug: entry.slug }) === uri);
}

/** The page body as markdown, headed by its title. */
export function renderDocsMarkdown({
  entry,
}: {
  entry: DocsIndexEntry;
}): string {
  return `# ${entry.title}\n\n${entry.content}`;
}
